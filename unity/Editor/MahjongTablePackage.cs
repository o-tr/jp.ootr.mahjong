using System;
using System.Collections.Generic;
using System.IO;
using TMPro;
using UnityEditor;
using UnityEngine;
using UnityEngine.SceneManagement;
using VRC.SDK3.Components;
using VRC.Udon;

// Turns the playtest table into the prefabs of the VPM package. Run it on a project staged with
// unity/scripts/vpm_package.py, which also copies the results back into unity/vpm.
public static partial class MahjongSoloScene {
    const string PrefabFolder = Root + "/Prefabs";
    const string PackageFiles = Root + "/package-files.txt";
    // What BuildPlaytest adds around the table; a world has its own.
    static readonly HashSet<string> WorldObjects = new HashSet<string> {
        "World", "Spawn", "Sun", "Preview Camera", "Floor", "Edge" };

    [MenuItem("Tools/Mahjong/Build package prefabs")]
    public static void BuildPackagePrefabs() {
        Directory.CreateDirectory(PrefabFolder);
        AssetDatabase.Refresh();
        PrepareFont();
        BuildPlaytest();
        var root = new GameObject("ootr式雀卓");
        foreach (var top in SceneManager.GetActiveScene().GetRootGameObjects())
            if (top != root && !WorldObjects.Contains(top.name)) top.transform.SetParent(root.transform, true);
        foreach (var type in new[] { typeof(VRCSceneDescriptor), typeof(VRC.Core.PipelineManager), typeof(Camera), typeof(Light) })
            if (root.GetComponentInChildren(type, true) != null)
                throw new InvalidOperationException("The table holds a world object: " + type.Name);
        // One table for both modes: the lobby switches it between three and four seats.
        var path = PrefabFolder + "/ootr式雀卓.prefab";
        PrefabUtility.SaveAsPrefabAsset(root, path, out bool success);
        if (!success) throw new IOException("Failed to save " + path);
        var saved = new List<string> { path, BuildCreditsPrefab() };
        AssetDatabase.SaveAssets();
        CheckAndListFiles(saved);
        Debug.Log("Mahjong package prefabs saved");
    }

    // Glyphs are drawn at run time: TextMesh Pro empties a dynamic atlas when it is saved, and a player's name can
    // hold any character. The larger atlas keeps the table's labels on one texture.
    static void PrepareFont() {
        const string path = Root + "/Fonts/Japanese SDF.asset";
        if (AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(path) != null) return;
        var source = AssetDatabase.LoadAssetAtPath<Font>(FontSource);
        if (source == null) throw new Exception("Stage the package font first");
        var created = TMP_FontAsset.CreateFontAsset(source, 48, 5, UnityEngine.TextCore.LowLevel.GlyphRenderMode.SDFAA,
            2048, 2048, AtlasPopulationMode.Dynamic, true);
        created.name = "Japanese SDF";
        created.material.name = "Japanese SDF Material";
        created.atlasTexture.name = "Japanese SDF Atlas";
        AssetDatabase.CreateAsset(created, path);
        AssetDatabase.AddObjectToAsset(created.material, created);
        AssetDatabase.AddObjectToAsset(created.atlasTexture, created);
        AssetDatabase.SaveAssets();
    }

    static string BuildCreditsPrefab() {
        var root = new GameObject("ootr式雀卓 Credits");
        var panel = Panel("Text", root.transform, Vector3.zero, 900, 300);
        var text = TextField("Credits", panel, 0, 0, 900, 300,
            "ootr式雀卓  © ootr and contributors\n" +
            "GPL-3.0-only with VRChat World Integration Exception 1.0\nhttps://github.com/o-tr/jp.ootr.mahjong\n" +
            "Font: Noto Sans JP © 2014-2021 Adobe (SIL OFL 1.1)", 30);
        text.enableWordWrapping = false;
        text.fontSharedMaterial = farTextMaterial;
        // White text alone cannot be read in front of a bright wall.
        var board = Cube("Backdrop", new Vector3(0, 0, .012f), new Vector3(1.04f, .24f, .004f),
            Mat("Result Backdrop", new Color(.04f, .05f, .07f)), root.transform);
        UnityEngine.Object.DestroyImmediate(board.GetComponent<Collider>());
        var path = PrefabFolder + "/ootr式雀卓 Credits.prefab";
        PrefabUtility.SaveAsPrefabAsset(root, path, out bool success);
        UnityEngine.Object.DestroyImmediate(root);
        if (!success) throw new IOException("Failed to save " + path);
        return path;
    }

    // Every asset the prefabs need is either one of ours, and then listed for the package, or comes with a
    // package or the TMP essentials that the user's project has as well.
    static void CheckAndListFiles(List<string> prefabs) {
        foreach (var path in prefabs) {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(path);
            foreach (var t in prefab.GetComponentsInChildren<Transform>(true))
                if (GameObjectUtility.GetMonoBehavioursWithMissingScriptCount(t.gameObject) != 0)
                    throw new InvalidOperationException("Missing script in " + path + ": " + t.name);
            foreach (var u in prefab.GetComponentsInChildren<UdonBehaviour>(true)) {
                if (u.programSource == null) throw new InvalidOperationException("Missing program in " + path + ": " + u.name);
                if (u.publicVariables.TryGetVariableValue("scenarioSeeds", out string[] seeds) && seeds != null && seeds.Length != 0)
                    throw new InvalidOperationException("Test seeds in " + path);
                foreach (var symbol in u.publicVariables.VariableSymbols)
                    if (u.publicVariables.TryGetVariableValue(symbol, out object value) && value is UnityEngine.Object held
                        && held != null && !EditorUtility.IsPersistent(held))
                        throw new InvalidOperationException("Scene reference in " + path + ": " + u.name + "." + symbol);
            }
        }
        var ours = new List<string>();
        foreach (var path in AssetDatabase.GetDependencies(prefabs.ToArray(), true)) {
            if (path.StartsWith(Root + "/", StringComparison.Ordinal) || path.StartsWith("Assets/Programs/", StringComparison.Ordinal))
                ours.Add(path);
            else if (!path.StartsWith("Packages/", StringComparison.Ordinal) && !path.StartsWith("Assets/TextMesh Pro/", StringComparison.Ordinal))
                throw new InvalidOperationException("Unexpected dependency: " + path);
        }
        ours.Sort(StringComparer.Ordinal);
        File.WriteAllText(PackageFiles, string.Join("\n", ours) + "\n");
    }
}
