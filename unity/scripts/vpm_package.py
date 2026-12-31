#!/usr/bin/env python3
"""Build the VPM package of the mahjong table.

  compile  compile the programs the table needs (unity/vpm/programs.txt) into a new build directory
  stage    copy the package assets, programs and editor scripts into a dedicated Unity project, where
           MahjongSoloScene.BuildPackagePrefabs makes the prefabs
  collect  copy what that build made back into unity/vpm
  pack     write the package zip and the build record; without --build it compiles first

unity/vpm holds the package as it ships, except the compiled programs (only their .meta files are
committed, so a program keeps its identity) and the files of BORROWED, which live elsewhere in the repository.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import zipfile

from batch_programs import validate_batch_programs

ROOT = Path(__file__).resolve().parents[2]
PACKAGE = ROOT / "unity/vpm"
BORROWED = {"LICENSE": "LICENSE", "Runtime/Art/tile-atlas.png": "unity/Art/tile-atlas.png"}
PROGRAMS = "Runtime/Programs/"
TYPEUDON = "@ootr/typeudon"
PROGRAM_LIST = PACKAGE / "programs.txt"
# Files of unity/vpm that only the build uses.
NOT_SHIPPED = {"programs.txt"}
# The script of the importer in jp.ootr.tasm; a program imported by another copy would lose its importer in a world.
IMPORTER_GUID = "70f7d03b1207e4730b04410d6a0bf903"
IMPORTER_PACKAGE = "jp.ootr.tasm"
# Package folder -> folder of the Unity project the prefabs are built in. References are by GUID, so they
# survive the move.
STAGED = {
    PROGRAMS: "Assets/Programs/",
    "Runtime/Art/": "Assets/Mahjong/Art/",
    "Runtime/Fonts/": "Assets/Mahjong/Fonts/",
    "Runtime/Materials/": "Assets/Mahjong/Materials/",
    "Runtime/Meshes/": "Assets/Mahjong/Meshes/",
    "Runtime/Prefabs/": "Assets/Mahjong/Prefabs/",
}
# What a program is compiled from.
COMPILED_PATHS = ("src/core", "src/vrc", "package.json", "pnpm-lock.yaml", "tsconfig.json")
SOURCE_PATHS = (*COMPILED_PATHS, "unity/Art", "unity/Editor", "unity/vpm", "docs/vpm-package.md",
                "unity/scripts/vpm_package.py", "unity/scripts/batch_programs.py",
                # Makes src/core/domain/services/ShantenSuitTransitions.ts.
                "scripts/generate-shanten-transitions.py", ".gitattributes", "LICENSE")


def git_files(*paths):
    if not (ROOT / ".git").exists():
        # The source archive that GitHub makes of a tag has no history; everything in it belongs to the package.
        found = [path for name in paths for path in [ROOT / name, *(ROOT / name).rglob("*")]]
        return sorted(path.relative_to(ROOT).as_posix() for path in found
                      if path.is_file() and "__pycache__" not in path.parts)
    out = subprocess.run(["git", "ls-files", "-z", "--", *map(str, paths)], cwd=ROOT, check=True, capture_output=True)
    return [name for name in out.stdout.decode().split("\0") if name]


def uncommitted(*paths):
    """Changed and untracked files, one path each."""
    if not (ROOT / ".git").exists():
        return []
    out = subprocess.run(["git", "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", *map(str, paths)],
                         cwd=ROOT, check=True, capture_output=True)
    return [line[3:] for line in out.stdout.decode().split("\0") if line]


def source_digest():
    digest = hashlib.sha256()
    for name in sorted(git_files(*COMPILED_PATHS)):
        digest.update(f"{name}\0{hashlib.sha256((ROOT / name).read_bytes()).hexdigest()}\n".encode())
    return digest.hexdigest()


def installed_compiler():
    """The version of TypeUdon that package.json names and its compiler for this computer, as pnpm installed them."""
    package = (ROOT / "node_modules" / TYPEUDON).resolve()
    wanted = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["devDependencies"].get(TYPEUDON)
    manifest = package / "package.json"
    version = json.loads(manifest.read_text(encoding="utf-8"))["version"] if manifest.is_file() else None
    if version is None or version != wanted:
        raise SystemExit(f"{TYPEUDON} {wanted} is not installed (found {version}); run: npx pnpm@10 install --frozen-lockfile")
    # npm installs only the compiler package of this platform, next to the main package.
    found = [path for name in ("typeudon", "typeudon.exe") for path in package.parent.glob(f"typeudon-*/dist/bin/{name}")]
    if len(found) != 1:
        raise SystemExit(f"{TYPEUDON} has no compiler for this computer")
    return version, found[0]


def compile_programs(build):
    """The compiler's receipt and programs in a new directory."""
    if build.exists():
        raise SystemExit(f"{build} exists already")
    version, compiler = installed_compiler()
    build = build.resolve()
    (build / "programs").mkdir(parents=True)
    sources = PROGRAM_LIST.read_text(encoding="utf-8").splitlines()
    inputs = {"typeudonVersion": version, "sourceSha256": source_digest(),
              "compilerSha256": hashlib.sha256(compiler.read_bytes()).hexdigest()}
    (build / "inputs.json").write_text(json.dumps(inputs, indent=2) + "\n", encoding="utf-8", newline="\n")
    with (build / "batch.json").open("w") as out, (build / "batch.stderr").open("w") as err:
        run = subprocess.run([str(compiler), "--batch", str(build / "programs"), *sources],
                             cwd=ROOT, stdout=out, stderr=err)
    if run.returncode != 0:
        raise SystemExit(f"The compiler did not finish every program; see {build}/batch.json and batch.stderr")
    compiled_programs(build)
    return build


def compiled_programs(build):
    """The programs of a build directory by file name, checked against the compiler's receipt."""
    build = build.resolve()
    sources = PROGRAM_LIST.read_text(encoding="utf-8").splitlines()
    checked = validate_batch_programs(build / "batch.json", build / "programs", sources,
                                      {source: PurePosixPath(source).stem for source in sources})
    return {path.name: path for _, path in checked}


def package_sources(programs):
    """Every file of the package by its path in it."""
    files = {}
    base = PACKAGE.relative_to(ROOT).as_posix() + "/"
    for name in git_files(PACKAGE):
        if name[len(base):] not in NOT_SHIPPED:
            files[name[len(base):]] = ROOT / name
    for name, source in BORROWED.items():
        files[name] = ROOT / source
    wanted = {name[:-len(".meta")] for name in files if name.startswith(PROGRAMS) and name.endswith(".tasm.meta")}
    if not wanted:
        raise SystemExit("unity/vpm lists no programs; run stage, the Unity build and collect first")
    names = {PurePosixPath(name).name for name in wanted}
    if names != programs.keys():
        raise SystemExit("The prefabs and programs.txt need different programs: " + ", ".join(sorted(names ^ programs.keys())))
    for name in wanted:
        if f"guid: {IMPORTER_GUID}" not in files[name + ".meta"].read_text(encoding="utf-8"):
            raise SystemExit(f"{name}.meta was not made by the importer package")
        files[name] = programs[PurePosixPath(name).name]
    return files


def check_metas(files):
    folders = {str(parent) for name in files for parent in PurePosixPath(name).parents if str(parent) != "."}
    assets = {name for name in files if not name.endswith(".meta")} | folders
    metas = {name[:-len(".meta")] for name in files if name.endswith(".meta")}
    if assets != metas:
        raise SystemExit("Asset and .meta files do not pair up: " + ", ".join(sorted(assets ^ metas)))
    guids = {}
    for name in sorted(metas):
        match = re.search(r"^guid: ([0-9a-f]{32})$", files[name + ".meta"].read_text(encoding="utf-8"), re.MULTILINE)
        if match is None or match[1] in guids:
            raise SystemExit(f"Missing or repeated guid: {name}.meta")
        guids[match[1]] = name


def zip_bytes(files):
    """The same input gives the same bytes: fixed order, time, mode and system."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name in sorted(files):
            data = files[name] if isinstance(files[name], bytes) else files[name].read_bytes()
            info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data)
    return buffer.getvalue()


def stage(args):
    project = args.project.resolve()
    if not (project / "ProjectSettings/ProjectVersion.txt").is_file():
        raise SystemExit("--project must be an existing dedicated Unity project")
    if (project / "Temp/UnityLockfile").exists():
        raise SystemExit("Close this Unity project before staging")
    programs = compiled_programs(args.build)
    for folder in ("Assets/Programs", "Assets/Mahjong"):
        if (project / folder).exists():
            shutil.rmtree(project / folder)
    pairs = [(program, "Assets/Programs/" + name) for name, program in programs.items()]
    for name in git_files(PACKAGE):
        inner = PurePosixPath(name).relative_to("unity/vpm").as_posix()
        pairs += [(ROOT / name, there + inner[len(here):]) for here, there in STAGED.items() if inner.startswith(here)]
    pairs += [(ROOT / source, there + name[len(here):]) for name, source in BORROWED.items()
              for here, there in STAGED.items() if name.startswith(here)]
    pairs += [(path, "Assets/Editor/" + path.name) for path in sorted((ROOT / "unity/Editor").glob("*.cs"))]
    for source, name in pairs:
        target = project / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    print(f"Staged {len(pairs)} files. Run -executeMethod MahjongSoloScene.BuildPackagePrefabs, then collect.")


def collect(args):
    project = args.project.resolve()
    listed = (project / "Assets/Mahjong/package-files.txt").read_text(encoding="utf-8").split("\n")
    made = {}
    for name in filter(None, listed):
        for here, there in STAGED.items():
            if name.startswith(there):
                made[here + name[len(there):]] = name
                break
        else:
            raise SystemExit("No package folder for " + name)
    missing = [name + suffix for name in made.values() for suffix in ("", ".meta") if not (project / (name + suffix)).is_file()]
    if missing:
        raise SystemExit("Missing in the project: " + ", ".join(missing))
    stale = [path for here in STAGED for path in (PACKAGE / here).rglob("*")
             if path.is_file() and path.relative_to(PACKAGE).as_posix().removesuffix(".meta") not in made
             and not path.with_name(path.name.removesuffix(".meta")).is_dir() and not path.name.startswith("OFL.txt")]
    unsaved = {ROOT / name for name in uncommitted(PACKAGE)} & set(stale)
    if unsaved:
        raise SystemExit("Commit or remove these first, they would be deleted: " + ", ".join(sorted(map(str, unsaved))))
    for path in stale:
        path.unlink()
    for inner, name in made.items():
        for suffix in ("", ".meta"):
            if suffix == "" and (inner.startswith(PROGRAMS) or inner in BORROWED):
                continue
            target = PACKAGE / (inner + suffix)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(project / (name + suffix), target)
    write_missing_metas()
    print(f"Collected {len(made)} assets into {PACKAGE}")


def write_missing_metas():
    """Unity writes .meta files only for what it imports; folders and documents get theirs here, once."""
    inside = [path for path in PACKAGE.rglob("*")
              if path.suffix != ".meta" and path.relative_to(PACKAGE).as_posix() not in NOT_SHIPPED] + [PACKAGE / name for name in BORROWED]
    for path in inside:
        meta = path.with_name(path.name + ".meta")
        if meta.exists():
            continue
        inner = path.relative_to(PACKAGE).as_posix()
        guid = hashlib.md5(("jp.ootr.mahjong/" + inner).encode()).hexdigest()
        if path.is_dir():
            body = "folderAsset: yes\nDefaultImporter:"
        elif path.suffix == ".cs":
            body = "MonoImporter:"
        elif path.suffix == ".asmdef":
            body = "AssemblyDefinitionImporter:"
        elif path.name == "package.json":
            body = "PackageManifestImporter:"
        elif path.suffix in (".md", ".txt"):
            body = "TextScriptImporter:"
        elif path.name in BORROWED and not path.suffix:
            body = "DefaultImporter:"
        else:
            raise SystemExit("Unity made no .meta file for " + inner)
        meta.write_text(f"fileFormatVersion: 2\nguid: {guid}\n{body}\n  externalObjects: {{}}\n  userData: \n"
                        "  assetBundleName: \n  assetBundleVariant: \n", encoding="utf-8", newline="\n")


def git_id(revision):
    """None in an unpacked source archive, which has no history."""
    if not (ROOT / ".git").exists():
        return None
    return subprocess.run(["git", "rev-parse", revision], cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip()


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def importer_pin(path, wanted):
    """The importer archive this version is released with; the dependency on it is a caret range."""
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read("package.json"))
    if manifest["name"] != IMPORTER_PACKAGE:
        raise SystemExit(f"{path} is {manifest['name']}, not {IMPORTER_PACKAGE}")
    lowest, version = ([int(part) for part in text.split(".")] for text in (wanted.removeprefix("^"), manifest["version"]))
    fixed = 1 if lowest[0] else 2
    if version[:fixed] != lowest[:fixed] or version < lowest:
        raise SystemExit(f"{path} is version {manifest['version']}, the package needs {wanted}")
    return {"name": manifest["name"], "version": manifest["version"], "zipSHA256": sha256(path)}


def refuse_uncommitted():
    if dirty := uncommitted(*SOURCE_PATHS):
        raise SystemExit("Commit these first, the published source has to match the package:\n" + "\n".join(dirty))


def pack(args):
    refuse_uncommitted()
    source_commit, source_tree = git_id("HEAD"), git_id("HEAD^{tree}")
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((PACKAGE / "package.json").read_text(encoding="utf-8"))
    name, version = manifest["name"], manifest["version"]
    importer = None if args.importer is None else importer_pin(args.importer, manifest["vpmDependencies"][IMPORTER_PACKAGE])
    if not re.search(rf"^## \[?{re.escape(version)}\]?", (PACKAGE / "CHANGELOG.md").read_text(encoding="utf-8"), re.MULTILINE):
        raise SystemExit(f"CHANGELOG.md has no entry for {version}")
    build = args.build or compile_programs(output / "build")
    inputs = (build / "inputs.json").read_bytes()
    if json.loads(inputs)["sourceSha256"] != source_digest():
        raise SystemExit(f"{build} was compiled from other sources than this commit's; compile again")
    programs = compiled_programs(build)
    files = package_sources(programs)
    check_metas(files)
    package = zip_bytes(files)
    digest = hashlib.sha256(package).hexdigest()

    # The files were read after compiling, which takes minutes.
    refuse_uncommitted()
    if git_id("HEAD") != source_commit:
        raise SystemExit("The checked-out commit changed while packing; pack again")

    # The name the published listing downloads from every release.
    target = output / "release.zip"
    target.write_bytes(package)
    record = {
        "package": {"name": name, "version": version, "zipSHA256": digest},
        "sourceCommit": source_commit, "sourceTree": source_tree, **json.loads(inputs),
        "receiptSha256": sha256(build / "batch.json"),
        "programs": {program: sha256(path) for program, path in sorted(programs.items())},
        "importer": importer, "testedWorldsSdk": args.tested_sdk,
    }
    (output / f"{name}-{version}-build.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"{target}  {len(files)} files, {len(package)} bytes, sha256 {digest}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(required=True)
    command = commands.add_parser("compile")
    command.add_argument("--build", required=True, type=Path, help="New directory for the receipt and the programs")
    command.set_defaults(run=lambda args: compile_programs(args.build))
    command = commands.add_parser("stage")
    command.add_argument("--project", required=True, type=Path)
    command.add_argument("--build", required=True, type=Path, help="Directory made by compile")
    command.set_defaults(run=stage)
    command = commands.add_parser("collect")
    command.add_argument("--project", required=True, type=Path)
    command.set_defaults(run=collect)
    command = commands.add_parser("pack")
    command.add_argument("--build", type=Path, help="Directory made by compile; without it, compile into <output>/build")
    command.add_argument("--output", required=True, type=Path)
    command.add_argument("--importer", type=Path, help="Zip of the importer package this version is released with, for the build record")
    command.add_argument("--tested-sdk", action="append", default=[], metavar="VERSION",
                         help="com.vrchat.worlds version this package was tested with, for the build record; repeatable")
    command.set_defaults(run=pack)
    args = parser.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
