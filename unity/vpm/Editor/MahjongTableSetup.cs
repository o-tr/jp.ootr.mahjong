using System.IO;
using UnityEditor;
using UnityEngine;

namespace jp.ootr.mahjong.Editor
{
    // The labels use the shaders of the TextMesh Pro essentials, which Unity keeps out of a project until they are
    // imported. Without them every label of the table is drawn in magenta.
    internal static class MahjongTableSetup
    {
        private const string Essentials = "Packages/com.unity.ugui/Package Resources/TMP Essential Resources.unitypackage";
        private const string Prefabs = "Packages/jp.ootr.mahjong/Runtime/Prefabs/";

        [InitializeOnLoadMethod]
        private static void ImportTextMeshPro() => EditorApplication.delayCall += () =>
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode || AssetDatabase.FindAssets("t:TMP_Settings").Length != 0) return;
            if (!File.Exists(Path.GetFullPath(Essentials)))
            {
                Debug.LogWarning("[ootr式雀卓] Import the TextMesh Pro essentials: Window > TextMeshPro > Import TMP Essential Resources");
                return;
            }
            Debug.Log("[ootr式雀卓] Importing the TextMesh Pro essentials the table's labels need");
            AssetDatabase.ImportPackage(Path.GetFullPath(Essentials), false);
        };

        [MenuItem("GameObject/ootr式雀卓/Table", false, 10)]
        private static void AddTable(MenuCommand command) => Add(command, "ootr式雀卓.prefab");

        [MenuItem("GameObject/ootr式雀卓/Credits", false, 11)]
        private static void AddCredits(MenuCommand command) => Add(command, "ootr式雀卓 Credits.prefab");

        private static void Add(MenuCommand command, string name)
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(Prefabs + name);
            if (prefab == null)
            {
                Debug.LogError("[ootr式雀卓] Missing prefab: " + Prefabs + name);
                return;
            }
            var placed = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
            GameObjectUtility.SetParentAndAlign(placed, command.context as GameObject);
            Undo.RegisterCreatedObjectUndo(placed, "Add " + placed.name);
            Selection.activeGameObject = placed;
        }
    }
}
