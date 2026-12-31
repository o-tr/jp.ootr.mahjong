using System;
using TMPro;
using UnityEditor;
using UnityEngine;
using VRC.SDK3.Components;
using VRC.Udon;

public static partial class MahjongSoloScene {
    internal const string PlaytestScenePath = "Assets/Mahjong/Playtest.unity";

    [MenuItem("Tools/Mahjong/Build playtest lobby")]
    public static void BuildPlaytest() {
        CreateWorld();
        // One physical table and one authoritative network state. The fourth
        // seat may be hidden by the lobby, so build all four sets of anchors once.
        BuildTable(4, true, false, true);
        var safety = Mat("Playtest Panel", new Color(.035f, .055f, .08f));
        for (int side = -1; side <= 1; side += 2) {
            Cube("Edge", new Vector3(0,.5f,3.95f*side), new Vector3(8,1,.1f), safety);
            Cube("Edge", new Vector3(3.95f*side,.5f,0), new Vector3(.1f,1,7.8f), safety);
        }
        var lobby = GameObject.Find("Lobby")?.GetComponent<UdonBehaviour>();
        var game = GameObject.Find("Game")?.GetComponent<UdonBehaviour>();
        var panel = GameObject.Find("Lobby Panel")?.transform;
        var fourthSeat = panel?.Find("Seat Button 3");
        if (lobby == null || game == null || panel == null || fourthSeat == null)
            throw new InvalidOperationException("Incomplete playtest table");
        Set(game, "allowTableModeSwitch", true);
        Set(lobby, "fourthSeatButton", fourthSeat.gameObject);
        var controls = new GameObject("Table Mode").transform;
        controls.SetParent(panel, false);
        var color = Mat("Table Mode", new Color(.08f, .23f, .46f));
        var three = AddModeButton(controls, lobby, "Three", "三麻", "three", -.22f, color);
        AddModeButton(controls, lobby, "Four", "四麻", "four", .22f, color);
        controls.gameObject.SetActive(false);
        Set(lobby, "modeControls", controls.gameObject);
        Set(lobby, "threeSeatModeButton", three);

        if (UnityEngine.Object.FindObjectsOfType<VRCSceneDescriptor>(true).Length != 1 ||
            UnityEngine.Object.FindObjectsOfType<VRC.Core.PipelineManager>(true).Length != 1)
            throw new InvalidOperationException("Expected one playtest world and one pipeline");
        SaveTableScene(PlaytestScenePath);
    }

    static GameObject AddModeButton(Transform controls, UdonBehaviour lobby, string name,
        string label, string type, float x, Material material) {
        var button = Button(name, label, new Vector3(x, 1.3f, -1.23f), material, controls, .39f);
        button.GetComponentInChildren<TextMeshPro>().fontSize = 3.6f;
        var relay = Behaviour(button, "LobbyButtonRelay");
        Set(relay, "lobbyUI", lobby);
        Set(relay, "buttonType", type);
        return button;
    }
}
