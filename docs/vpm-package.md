# VPM package of the table

`unity/vpm/` is the package `jp.ootr.mahjong` as it ships, with these exceptions:

- `programs.txt` lists the behaviours the table uses. It is build input and is not shipped.
- The compiled programs are not committed, only their `.meta` files, so a program keeps its GUID between releases.
- `LICENSE` and `tile-atlas.png` are taken from the repository when packing.

The version and the dependencies are in `unity/vpm/package.json` only. The changelog needs an entry for that version.

## Release build

With the prefabs committed, two commands install the compiler, compile the programs and write the package zip and a build
record:

    npx pnpm@10 install --frozen-lockfile
    python3 unity/scripts/vpm_package.py pack --output "$OUT"

The compiler is `@ootr/typeudon` from npm, in the version that `package.json` and `pnpm-lock.yaml` name. To use a newer one, raise it
there.

`$OUT` must not hold an earlier `build` directory. The package zip is written as `release.zip`, the
name that the published listing downloads from every release. The command publishes nothing.

The listing https://o-tr.github.io/vpm/vpm.json is generated from the GitHub releases of the repositories it names. It has to
read the manifest of this package at `unity/vpm/package.json` of each release's tag, and it downloads `release.zip`.

The command refuses

- uncommitted changes, also ones made while it runs, because the source in the commit has to match the package;
- a program the compiler did not report, one that differs from its receipt, or a build of other sources;
- to compile when another version of the compiler is installed than `package.json` names;
- a difference between `programs.txt` and the programs the prefabs use;
- an asset without `.meta` or the reverse, and a repeated GUID.

It also writes a build record, `<name>-<version>-build.json`, which stays outside the zip. It ties the package to one set
of inputs: the commit and tree of this repository, the version and SHA-256 of the compiler, the SHA-256 of its receipt, of
every program and of the zip. Commit and tree are `null` when packing from a downloaded source archive, which has no history.
`--importer <zip>` adds the importer archive released with it, and `--tested-sdk <version>` the Worlds SDK versions it was
tested with. Those are known only after the test, so pack once, test the zip, then pack again with `--build "$OUT/build"` and
both options, and check that the zip still has the tested SHA-256.

The same commit and programs give the same bytes with the same zlib version.

The source archive that GitHub offers for a tag can be packed with the same commands; it needs no git history.

## After a change to the scene builder, exported fields or materials

The prefabs are made by Unity from `MahjongSoloScene.BuildPlaytest`. Use a dedicated Worlds project with the TASM importer
package and the TextMesh Pro essentials, and close Unity before staging. Run the commands on Linux or WSL from the
repository root, in the same environment, because the receipt holds absolute paths.

    python3 unity/scripts/vpm_package.py compile --build "$BUILD"
    python3 unity/scripts/vpm_package.py stage --build "$BUILD" --project "$PROJECT"
    # Unity: -executeMethod MahjongSoloScene.BuildPackagePrefabs
    python3 unity/scripts/vpm_package.py collect --project "$PROJECT"

`stage` replaces `Assets/Programs` and `Assets/Mahjong` of that project. Review and commit what `collect` changed under
`unity/vpm/`, then pack.

## Check before a release

Install the zip into a new Worlds project without this repository's files, let the importer come in as a
dependency, drag the table into a scene, and in a local Build & Test play a match with three players, switch the same table and play one with four.
