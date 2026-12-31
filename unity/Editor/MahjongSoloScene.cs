using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using TMPro;
using VRC.SDK3.Components;
using VRC.SDKBase;
using VRC.Udon;
using VRC.Udon.Common;
using VRC.Udon.Common.Interfaces;
using jp.ootr.TASM.Editor;

// Editor-only scene builder. All game decisions are made by TypeUdon-generated programs.
public static partial class MahjongSoloScene {
    const string Root = "Assets/Mahjong";
    static TMP_FontAsset font;
    static Material textMaterial;
    static Material farTextMaterial;
    static UdonBehaviour Behaviour(GameObject go, string program, bool manual=false) {
        var a=AssetDatabase.LoadAssetAtPath<TASMProgramAsset>("Assets/Programs/"+program+".tasm");
        if(a==null || a.SerializedProgramAsset==null) throw new Exception("Missing or invalid TASM: "+program);
        var u=go.AddComponent<UdonBehaviour>();
        u.programSource=a;
        u.SyncMethod=manual ? Networking.SyncType.Manual : Networking.SyncType.None;
        return u;
    }
    static UdonBehaviour Behaviour(string name, string program, bool manual=false) => Behaviour(new GameObject(name),program,manual);
    static void Set<T>(UdonBehaviour u,string n,T v) {
        var program = ((TASMProgramAsset)u.programSource).SerializedProgramAsset.RetrieveProgram();
        if (!program.SymbolTable.GetExportedSymbols().Contains(n))
            throw new Exception("Missing exported scene field " + u.name + "." + n);
        var declared = program.Heap.GetHeapVariableType(program.SymbolTable.GetAddressFromSymbol(n));
        if (declared != typeof(T))
            throw new Exception("Scene field type mismatch: " + u.name + "." + n + " expects " + declared + ", got " + typeof(T));
        if (!u.publicVariables.TrySetVariableValue(n,v) && !u.publicVariables.TryAddVariable(new UdonVariable<T>(n,v)))
            throw new Exception("Cannot set "+u.name+"."+n+" type="+typeof(T));
        EditorUtility.SetDirty(u);
    }
    static GameObject Cube(string name,Vector3 pos,Vector3 scale,Material material,Transform parent=null) {
        var g=GameObject.CreatePrimitive(PrimitiveType.Cube); g.name=name;
        if(parent!=null) g.transform.SetParent(parent,false);
        g.transform.localPosition=pos; g.transform.localScale=scale;
        if(material!=null) g.GetComponent<Renderer>().sharedMaterial=material;
        return g;
    }
    static Material Mat(string name,Color color,Texture2D texture=null) {
        string path=Root+"/Materials/"+name+".mat";
        var m=AssetDatabase.LoadAssetAtPath<Material>(path);
        if(m==null){m=new Material(Shader.Find("Standard"));AssetDatabase.CreateAsset(m,path);}
        m.color=color; if(texture!=null)m.mainTexture=texture; EditorUtility.SetDirty(m); return m;
    }
    static Transform Anchor(string name,Vector3 pos,float yaw=0) {
        var g=new GameObject(name); g.transform.position=pos; g.transform.rotation=Quaternion.Euler(0,yaw,0); return g.transform;
    }
    // White text has to stay readable against a bright sky or floor, whatever world the table is in.
    static Material OutlinedText(string name,float outline,float dilate) {
        string path=Root+"/Materials/"+name+".mat";
        var m=AssetDatabase.LoadAssetAtPath<Material>(path);
        if(m==null){m=new Material(font.material);AssetDatabase.CreateAsset(m,path);}
        else m.CopyPropertiesFromMaterial(font.material);
        m.EnableKeyword("OUTLINE_ON");
        m.SetColor("_OutlineColor",new Color(.02f,.03f,.05f));m.SetFloat("_OutlineWidth",outline);m.SetFloat("_FaceDilate",dilate);
        EditorUtility.SetDirty(m);return m;
    }
    // The lines beyond the far edge are read from about four metres, where a thin outline vanishes, and
    // from behind they would cover the back of the lobby panel, so only their front is drawn.
    static Material FarText() {
        var m=OutlinedText("Far Text",.55f,.55f);
        m.SetFloat("_CullMode",(float)UnityEngine.Rendering.CullMode.Back);
        return m;
    }
    static TextMeshPro Label(string name,string value,Vector3 pos,Transform parent=null) {
        var go=new GameObject(name);
        if(parent!=null)go.transform.SetParent(parent,false);
        go.transform.localPosition=pos; go.transform.localRotation=Quaternion.identity;
        var t=go.AddComponent<TextMeshPro>(); if(font!=null){t.font=font;t.fontSharedMaterial=textMaterial;}
        t.text=value;t.alignment=TextAlignmentOptions.Center;t.fontSize=2f;t.rectTransform.sizeDelta=new Vector2(2,0.25f);
        t.color=Color.white;return t;
    }
    // Status lines are about 6 cm tall and never wrap: they hang beyond the far edge of the table.
    static TextMeshPro StatusLabel(string name,string value,Vector3 pos,Transform parent) {
        var t=Label(name,value,pos,parent);
        if(font!=null)t.fontSharedMaterial=farTextMaterial;
        t.transform.localScale=Vector3.one*.45f;
        t.rectTransform.sizeDelta=new Vector2(12,.25f);
        t.enableWordWrapping=false;
        return t;
    }
    // The label's world size is fixed (about 3 cm characters) whatever the button's own size.
    const float LabelWorldScale = .15f;
    static GameObject Button(string name,string label,Vector3 pos,Material mat,Transform parent=null,float width=.24f) {
        var size=new Vector3(width,.08f,.08f);
        var g=Cube(name,pos,size,mat,parent);
        var t=Label("Label",label,new Vector3(0,0,-.54f),g.transform);
        t.transform.localScale=new Vector3(LabelWorldScale/size.x,LabelWorldScale/size.y,LabelWorldScale/size.z);
        t.rectTransform.sizeDelta=new Vector2(width/LabelWorldScale*4f,.25f);
        return g;
    }
    // World-space canvases keep the existing TMP UGUI display APIs; the physical buttons
    // continue to use Udon Interact, so no editor-only input reaches the game.
    static RectTransform Panel(string name, Transform parent, Vector3 position, float width, float height) {
        var go = new GameObject(name, typeof(RectTransform), typeof(Canvas));
        var rect = (RectTransform)go.transform;
        if (parent != null) rect.SetParent(parent, false);
        rect.localPosition = position;
        rect.localRotation = Quaternion.identity;
        rect.localScale = Vector3.one * .001f;
        rect.sizeDelta = new Vector2(width, height);
        go.GetComponent<Canvas>().renderMode = RenderMode.WorldSpace;
        return rect;
    }
    static TextMeshProUGUI TextField(string name, RectTransform panel, float x, float y,
        float width, float height, string initial = "", float size = 28) {
        var go = new GameObject(name, typeof(RectTransform), typeof(TextMeshProUGUI));
        var rect = (RectTransform)go.transform;
        rect.SetParent(panel, false);
        rect.anchoredPosition = new Vector2(x, y);
        rect.sizeDelta = new Vector2(width, height);
        var text = go.GetComponent<TextMeshProUGUI>();
        text.font = font;
        text.fontSharedMaterial = textMaterial;
        text.fontSize = size;
        text.text = initial;
        text.alignment = TextAlignmentOptions.Center;
        text.color = Color.white;
        text.raycastTarget = false;
        return text;
    }
    static TextMeshProUGUI Shrinkable(TextMeshProUGUI text, float smallest) {
        text.enableAutoSizing = true;
        text.fontSizeMin = smallest;
        text.fontSizeMax = text.fontSize;
        return text;
    }
    static void BuildLocalTileReadings(UdonBehaviour renderer,
        Transform seatControls, Transform settings, Material button) {
        // This canvas is local-only; the renderer writes only the seated
        // client's own hand. The two empty labels share a location but are
        // mutually exclusive, and TextField disables raycast targets.
        var panel = Panel("Local Tile Readings", seatControls,
            new Vector3(-1.72f,1.42f,-.92f), 940, 260);
        Set(renderer,"tileReadingText",
            TextField("Local Tile Reading",panel,0,0,930,248,"",32));
        Set(renderer,"largeTileReadingText",
            TextField("Large Local Tile Reading",panel,0,0,930,248,"",44));

        var reading = Button("Tile Readings","牌名 / Tiles",
            new Vector3(-.96f,.43f,-1.34f),button,settings);
        var readingRelay = Behaviour(reading,"TileReadingButtonRelay");
        Set(readingRelay,"gameRenderer",renderer);
        Set(readingRelay,"toggleSize",false);
        var size = Button("Tile Reading Size","大小 / Size",
            new Vector3(-.675f,.43f,-1.34f),button,settings);
        var sizeRelay = Behaviour(size,"TileReadingButtonRelay");
        Set(sizeRelay,"gameRenderer",renderer);
        Set(sizeRelay,"toggleSize",true);
    }
    static void BuildLobbyLabels(UdonBehaviour lobby, Transform root, int manualSeats) {
        int seats = manualSeats == 0 ? 4 : manualSeats;
        // Not at eye height: people without a seat keep this panel while they can join, and it would cover the
        // hand result behind it. Not higher: the next step has to stay in view from the seat buttons.
        var panel = Panel("Lobby labels", root, new Vector3(0,2.1f,-1.24f), 1040, 360);
        var backdrop = Mat("Result Backdrop",new Color(.04f,.05f,.07f));
        var board = Cube("Lobby Backdrop",new Vector3(0,30,12),new Vector3(1040,420,4),backdrop,panel);
        UnityEngine.Object.DestroyImmediate(board.GetComponent<Collider>());
        // Everyone reads this panel before a match, seated or not, so it does not turn to one seat; its back
        // says where to look.
        var back = TextField("Lobby Back",panel,0,0,990,200,"案内は反対側です\nInfo is on the other side",64);
        back.rectTransform.localPosition = new Vector3(0,30,18);
        back.rectTransform.localRotation = Quaternion.Euler(0,180,0);
        // The line that says what to do next hangs lowest, closest to eye height.
        Set(lobby,"ruleSummaryText",Shrinkable(TextField("Lobby Rules",panel,0,150,990,148,"",32),18));
        var labels = new TextMeshProUGUI[seats];
        for (int i=0; i<seats; i++) {
            var label = Shrinkable(TextField("Lobby Seat " + i, panel,
                (i - (seats-1)*.5f)*250, 42, 240, 52, "Seat " + (i+1), 34), 16);
            label.overflowMode = TextOverflowModes.Ellipsis;
            labels[i] = label;
        }
        Set(lobby,"seatButtonTexts",labels);
        Set(lobby,"playerCountText",TextField("Lobby Count",panel,0,-12,400,44,"",34));
        Set(lobby,"lobbyStatusText",Shrinkable(TextField("Lobby Status",panel,0,-104,990,112,"Waiting for players",46),20));
    }
    static void BuildStatusDisplays(UdonBehaviour renderer, UdonBehaviour tiles, Transform displays) {
        var info = Behaviour("Player Info", "VRChatPlayerInfoDisplay");
        var center = Behaviour("Table Center", "VRChatTableCenterDisplay");
        var status = Behaviour("Status Indicator", "VRChatStatusIndicator");
        Set(renderer,"playerInfoDisplay",info);
        Set(renderer,"tableCenterDisplay",center);
        Set(renderer,"statusIndicator",status);
        var names = new TextMeshProUGUI[4];
        var scores = new TextMeshProUGUI[4];
        var winds = new TextMeshProUGUI[4];
        var dealers = new GameObject[4];
        var turns = new GameObject[4];
        var roots = new GameObject[4];
        var sticks = new GameObject[4];
        // One plate per seat lies flat on the table in front of the seat's pond, so it reads upright for
        // its owner and is never mirrored for the others.
        for (int i=0;i<4;i++) {
            var rot = Quaternion.Euler(0,-i*90,0);
            var seat = Panel("Seat Info " + i,null,rot*new Vector3(.62f,.93f,-.55f),480,200);
            seat.localRotation = rot*Quaternion.Euler(90,0,0);
            roots[i] = seat.gameObject;
            names[i] = TextField("Seat Name " + i,seat,0,62,470,60,"",36);
            scores[i] = TextField("Seat Score " + i,seat,0,-2,470,76,"",64);
            winds[i] = TextField("Seat Wind " + i,seat,-150,-62,150,60,"",40);
            dealers[i] = TextField("Dealer " + i,seat,0,-62,150,60,"親",40).gameObject;
            turns[i] = TextField("Turn " + i,seat,150,-62,150,60,"手番",40).gameObject;
            sticks[i] = Cube("Riichi Stick " + i,rot*new Vector3(.22f,.91f,-.335f),i%2==0?new Vector3(.20f,.012f,.024f):new Vector3(.024f,.012f,.20f),Mat("Riichi Stick",Color.white));
            dealers[i].SetActive(false); turns[i].SetActive(false); roots[i].SetActive(false); sticks[i].SetActive(false);
        }
        Set(info,"playerNameTexts",names); Set(info,"playerScoreTexts",scores); Set(info,"playerWindTexts",winds);
        Set(info,"dealerIndicators",dealers); Set(info,"turnHighlights",turns); Set(info,"playerInfoRoots",roots);
        Set(tiles,"riichiStickObjects",sticks);
        var table = Panel("Round Info",displays,new Vector3(0,1.3f,1.45f),1450,160);
        table.localScale = Vector3.one * .0017f;
        Set(center,"roundDisplayRoot",table.gameObject);
        Set(center,"roundWindText",TextField("Round Wind",table,-625,32,130,70,"",56));
        Set(center,"roundNumberText",TextField("Round Number",table,-485,32,160,70,"",56));
        Set(center,"honbaText",TextField("Honba",table,-240,32,260,70,"",48));
        Set(center,"riichiSticksText",TextField("Deposits",table,50,32,300,70,"",48));
        Set(center,"wallRemainingText",TextField("Wall Remaining",table,420,32,450,70,"",48));
        var indicators = new GameObject[4];
        for (int i=0;i<4;i++) {
            indicators[i] = TextField("Current Seat " + i,table,-450+i*300,-32,280,50,"手番: 席" + (i+1),40).gameObject;
            indicators[i].SetActive(false);
        }
        foreach (var line in table.GetComponentsInChildren<TextMeshProUGUI>(true)) line.fontSharedMaterial = farTextMaterial;
        Set(center,"turnIndicators",indicators); table.gameObject.SetActive(false);
        var warning = Panel("Furiten Panel",displays,new Vector3(0,1.00f,-1.13f),600,100);
        Set(status,"furitenWarningRoot",warning.gameObject);
        Set(status,"furitenWarningText",TextField("Furiten",warning,0,0,590,90));
        warning.gameObject.SetActive(false);
    }
    static void BuildResultLabels(UdonBehaviour result, Transform root) {
        // Lower or nearer, the board hides the opened hands across the table from a seated or standing player.
        var panel = Panel("Result Labels",root,new Vector3(0,1.732f,-.14f),1500,1050);
        panel.localScale = Vector3.one * .0008f;
        // A dark board behind the rows keeps the table and hands from showing through the text.
        var board=Cube("Result Backdrop",panel.localPosition+new Vector3(0,0,.012f),new Vector3(1.24f,.88f,.004f),Mat("Result Backdrop",new Color(.04f,.05f,.07f)),root);
        UnityEngine.Object.DestroyImmediate(board.GetComponent<Collider>());
        Set(result,"resultTitleText",TextField("Result Title",panel,0,475,1450,70,"",44));
        Set(result,"resultSubtitleText",TextField("Result Subtitle",panel,0,405,1450,56,"",36));
        var winners = new GameObject[3]; var names = new TextMeshProUGUI[3];
        var yaku = new TextMeshProUGUI[3]; var hanFu = new TextMeshProUGUI[3]; var points = new TextMeshProUGUI[3];
        for (int i=0;i<3;i++) {
            var row = Panel("Winner " + i,panel,new Vector3(0,325-i*110,0),1450,105);
            row.localScale=Vector3.one; winners[i]=row.gameObject;
            names[i]=Shrinkable(TextField("Winner Name " + i,row,-510,0,420,90,"",42),20);
            yaku[i]=TextField("Yaku " + i,row,0,0,590,90,"",34);
            yaku[i].enableAutoSizing=true; yaku[i].fontSizeMin=16; yaku[i].fontSizeMax=34;
            hanFu[i]=TextField("Han Fu " + i,row,415,0,220,90,"",34);
            points[i]=TextField("Points " + i,row,625,0,220,90,"",34);
            row.gameObject.SetActive(false);
        }
        Set(result,"winnerPanels",winners); Set(result,"winnerNameTexts",names); Set(result,"yakuListTexts",yaku); Set(result,"hanFuTexts",hanFu); Set(result,"pointsTexts",points);
        var scoreNames=new TextMeshProUGUI[4]; var oldScores=new TextMeshProUGUI[4]; var newScores=new TextMeshProUGUI[4]; var deltas=new TextMeshProUGUI[4];
        var tenpaiNames=new TextMeshProUGUI[4]; var tenpaiStatuses=new TextMeshProUGUI[4];
        var tenpai=Panel("Tenpai Panel",panel,new Vector3(0,-250,0),1450,220); tenpai.localScale=Vector3.one;
        Set(result,"scoreHeaderTexts",new[] {
            TextField("Score Header Name",panel,-510,5,420,50,"プレイヤー",34),
            TextField("Score Header Before",panel,-125,5,300,50,"前",34),
            TextField("Score Header After",panel,205,5,300,50,"後",34),
            TextField("Score Header Delta",panel,535,5,300,50,"増減",34),
        });
        for(int i=0;i<4;i++) {
            float y=-48-i*45;
            scoreNames[i]=Shrinkable(TextField("Result Seat " + i,panel,-510,y,420,54,"",36),18);
            oldScores[i]=TextField("Old Score " + i,panel,-125,y,300,44,"",36);
            newScores[i]=TextField("New Score " + i,panel,205,y,300,44,"",36);
            deltas[i]=TextField("Score Delta " + i,panel,535,y,300,44,"",36);
            tenpaiNames[i]=Shrinkable(TextField("Tenpai Name " + i,tenpai,-540+i*360,-10,345,54,"",34),18);
            tenpaiStatuses[i]=TextField("Tenpai Status " + i,tenpai,-540+i*360,-58,345,46,"",34);
        }
        Set(result,"scoreChangeNameTexts",scoreNames); Set(result,"scoreChangeOldTexts",oldScores); Set(result,"scoreChangeNewTexts",newScores); Set(result,"scoreChangeDeltaTexts",deltas);
        Set(result,"tenpaiPanel",tenpai.gameObject); Set(result,"tenpaiPlayerTexts",tenpaiNames); Set(result,"tenpaiStatusTexts",tenpaiStatuses); tenpai.gameObject.SetActive(false);
        Set(result,"continueStatusText",TextField("Continue Status",panel,0,-380,1450,60,"",36));
        var detail = Panel("Winning Hand Detail",root,new Vector3(1.19f,1.732f,-.14f),1450,1050);
        detail.localScale = Vector3.one * .0008f;
        var detailBoard=Cube("Detail Backdrop",new Vector3(0,0,15),new Vector3(1475,1100,5),
            Mat("Result Backdrop",new Color(.04f,.05f,.07f)),detail);
        UnityEngine.Object.DestroyImmediate(detailBoard.GetComponent<Collider>());
        var detailText=TextField("Detail Breakdown",detail,0,0,1390,975,"",33);
        detailText.alignment=TextAlignmentOptions.TopLeft;
        detailText.enableAutoSizing=true;detailText.fontSizeMin=18;detailText.fontSizeMax=33;
        Set(result,"winDetailPanel",detail.gameObject);Set(result,"winDetailText",detailText);
        detail.gameObject.SetActive(false);
    }
    internal const string FontSource = Root+"/Fonts/Japanese.ttf";
    static TMP_FontAsset JapaneseFont() {
        var source = AssetDatabase.LoadAssetAtPath<Font>(FontSource);
        if (source == null) return null;
        const string path = Root+"/Fonts/Japanese SDF.asset";
        var existing = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(path);
        if (existing != null) return existing;
        // A dynamic atlas rasterizes whatever the programs write at run time.
        var created = TMP_FontAsset.CreateFontAsset(source);
        created.name = "Japanese SDF";
        AssetDatabase.CreateAsset(created, path);
        created.material.name = "Japanese SDF Material";
        created.atlasTexture.name = "Japanese SDF Atlas";
        AssetDatabase.AddObjectToAsset(created.material, created);
        AssetDatabase.AddObjectToAsset(created.atlasTexture, created);
        AssetDatabase.SaveAssets();
        return created;
    }
    static void CreateWorld() {
        Directory.CreateDirectory(Root+"/Materials");
        AssetDatabase.Refresh();
        EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,NewSceneMode.Single);
        // The package can supply a default font if TMP Essentials are already installed.
        font=TMP_Settings.defaultFontAsset;
        var japanese = JapaneseFont();
        if (japanese != null) font = japanese;
        var args = Environment.GetCommandLineArgs();
        int fontIndex = Array.IndexOf(args, "-mahjongFont");
        if (fontIndex >= 0) {
            if (fontIndex+1 >= args.Length) throw new ArgumentException("Missing -mahjongFont asset path");
            font = AssetDatabase.LoadAssetAtPath<TMP_FontAsset>(args[fontIndex+1]);
        }
        if (font == null) throw new Exception("Import TMP Essentials or supply an existing TMP font asset via -mahjongFont");
        textMaterial=OutlinedText("Outlined Text",.22f,.12f);farTextMaterial=FarText();
        var world=new GameObject("World");
        var descriptor=world.AddComponent<VRCSceneDescriptor>();
        if(world.GetComponent<VRC.Core.PipelineManager>()==null)world.AddComponent<VRC.Core.PipelineManager>();
        var spawn=Anchor("Spawn",new Vector3(0,0,-2.0f));
        descriptor.spawns=new[]{spawn};
        var light=new GameObject("Sun").AddComponent<Light>(); light.type=LightType.Directional;light.transform.rotation=Quaternion.Euler(45,-35,0);
        var camera=new GameObject("Preview Camera").AddComponent<Camera>();camera.transform.position=new Vector3(0,3.3f,-2.8f);
        camera.transform.LookAt(new Vector3(0,.8f,0));camera.gameObject.SetActive(false);
    }
    // What only the scenes for tests need. Without them these calls do nothing.
    static partial void TestSeeds(ref string[] seeds);
    static partial void AddTestDriver(UdonBehaviour lobby, UdonBehaviour input, GameObject start, GameObject pass);
    // Legacy smoke scenes use the original auto-seating path.
    // A playtest table has explicit seat buttons and its own network graph.
    static UdonBehaviour BuildTable(int seats, bool multi, bool probe, bool playtest = false) {
        if (playtest && (!multi || probe || (seats != 3 && seats != 4)))
            throw new ArgumentException("Expected a networked three- or four-seat playtest");
        var green=Mat("Table",new Color(.08f,.29f,.20f));
        var floor=Mat("Floor",new Color(.32f,.34f,.37f));
        var button=Mat("Button",new Color(.13f,.25f,.42f));
        var tileBack=Mat("Back",new Color(.12f,.45f,.36f));
        var highlight=Mat("Highlight",new Color(1f,.74f,.12f));
        Cube("Floor",new Vector3(0,-.1f,0),new Vector3(8,.2f,8),floor);
        Cube("Table",new Vector3(0,.79f,0),new Vector3(2.5f,.18f,2.5f),green);
        var input=Behaviour("Input","VRChatInputController");
        var tiles=Behaviour("Tiles","VRChatTileRenderer");
        var renderer=Behaviour("Game Renderer","VRChatGameRenderer");
        var adapter=multi ? Behaviour("Network State","VRChatMultiNetworkAdapter",true) : Behaviour("Offline Adapter","VRChatSoloNetworkAdapter");
        if(multi){
            for(int i=0;i<4;i++){
                var box=Behaviour("Seat Mailbox "+i,"SeatMailbox",true);
                Set(box,"adapter",adapter);Set(box,"seat",i);Set(adapter,"mailbox"+i,box);
            }
        }
        var bridge=Behaviour("Bridge","VRChatNetworkAdapterBridge");
        var game=Behaviour("Game","NetworkGameOrchestrator");
        var boot=Behaviour("Bootstrap","NetworkUIBootstrap");
        var lobby=Behaviour("Lobby","VRChatLobbyUI");
        var result=Behaviour("Result","VRChatResultDisplay");
        Set(bridge,"adapter",adapter);
        Set(boot,"bridge",bridge);Set(boot,"orchestrator",game);Set(boot,"tileRenderer",tiles);Set(boot,"gameRenderer",renderer);Set(boot,"inputController",input);Set(boot,"lobbyUI",lobby);
        // The existing smoke/matrix fixtures deliberately replay with 25000 points per seat.
        Set(boot,"playerCount",seats);Set(boot,"initialScore",playtest ? -1 : 25000);Set(boot,"timeoutSeconds",0);
        if (playtest) Set(game,"manualSeating",true);
        // Wall seeds for successive rounds; only the scenario smoke passes them.
        var wallSeeds=new string[0]; if(!playtest) TestSeeds(ref wallSeeds); Set(game,"scenarioSeeds",wallSeeds);
        Set(renderer,"tileRenderer",tiles);Set(renderer,"resultDisplay",result);Set(boot,"winDetailDisplay",result);
        // What every player reads: the bootstrap turns the whole group to the local seat.
        var displays = playtest ? new GameObject("Local Seat Displays").transform : null;
        if (playtest) Set(boot,"seatDisplays",displays.gameObject);
        BuildStatusDisplays(renderer,tiles,displays);
        Set(boot,"liveStandingsText",StatusLabel("Live Standings","",new Vector3(0,2.01f,1.45f),displays));
        // Separate bounded row: never append a forecast to the no-wrap standings.
        Set(boot,"closingPlacementText",StatusLabel("Closing Placement","",new Vector3(0,2.14f,1.45f),displays));
        Set(boot,"actionCountdownText",StatusLabel("Action Countdown","",new Vector3(0,1.88f,1.45f),displays));
        Set(renderer,"messageTextMesh",StatusLabel("Message","待機中",new Vector3(0,1.75f,1.45f),displays));
        Set(renderer,"errorTextMesh",StatusLabel("Error","",new Vector3(0,1.62f,1.45f),displays));
        var hand=new Transform[4];var disc=new Transform[4];var meld=new Transform[4];var kita=new Transform[4];
        for(int i=0;i<4;i++){
            var rot=Quaternion.Euler(0,-i*90,0);
            hand[i]=Anchor("Hand"+i,rot*new Vector3(-.82f,.92f,-1.12f),-i*90);
            disc[i]=Anchor("Discard"+i,rot*new Vector3(-.30f,.92f,-.42f),-i*90);
            meld[i]=Anchor("Meld"+i,rot*new Vector3(.98f,.92f,-1.12f),-i*90);
            kita[i]=Anchor("Kita"+i,rot*new Vector3(-.95f,.92f,-.80f),-i*90);
        }
        Set(tiles,"handRoots",hand);Set(tiles,"discardRoots",disc);Set(tiles,"meldRoots",meld);Set(tiles,"kitaRoots",kita);
        var indicators=new GameObject[4];
        for(int i=0;i<4;i++){
            var rot=Quaternion.Euler(0,-i*90,0);
            indicators[i]=Cube("Current Player "+i,rot*new Vector3(0,.88f,-.94f),i%2==0?new Vector3(.3f,.02f,.04f):new Vector3(.04f,.02f,.3f),highlight);
            indicators[i].SetActive(false);
        }
        Set(tiles,"currentPlayerIndicators",indicators);
        // The renderer's generic element API is never driven with ids; empty tables keep the arrays non-null.
        Set(tiles,"elementIds",new string[0]);Set(tiles,"elementObjects",new GameObject[0]);
        Set(tiles,"elementTextUGUIs",new TextMeshProUGUI[0]);Set(tiles,"elementTextMeshes",new TextMeshPro[0]);
        Set(tiles,"doraRoot",Anchor("Dora",new Vector3(-.196f,.92f,0f)));
        Set(tiles,"poolRoot",Anchor("Tile Pool",new Vector3(0,-10,0)));
        Set(tiles,"handSpacing",.105f);Set(tiles,"discardSpacingX",.12f);Set(tiles,"discardSpacingZ",.14f);Set(tiles,"meldSpacing",.112f);Set(tiles,"meldGap",.02f);Set(tiles,"kitaSpacing",.1f);Set(tiles,"highlightOffsetY",.06f);Set(tiles,"stackOffsetY",.045f);Set(tiles,"discardColumns",6);
        var codes=new List<string>();
        foreach(var suit in new[]{"m","p","s","z"}) for(int i=suit=="z"?1:0;i<=(suit=="z"?7:9);i++)
            codes.Add(i+suit);
        Set(tiles,"tileCodes",codes.ToArray());Set(tiles,"tileBackMaterial",tileBack);
        var tile=Cube("Tile Template",new Vector3(0,-10,0),new Vector3(.09f,.045f,.13f),tileBack);
        var materials=new List<Material>();
        bool usesAtlas = TryBuildTileAtlas(tiles, tile, codes);
        if (playtest && usesAtlas) Set(tiles, "standingHandLift", .0425f);
        if (!usesAtlas) {
            foreach (var code in codes) {
                var suit=code[1];
                var tex=AssetDatabase.LoadAssetAtPath<Texture2D>(Root+"/Art/"+code+".png");
                materials.Add(Mat("Tile_"+code,tex!=null?Color.white:(suit=='m'?new Color(.92f,.7f,.7f):suit=='p'?new Color(.7f,.8f,.95f):suit=='s'?new Color(.65f,.95f,.72f):Color.white),tex));
            }
        }
        Set(tiles,"tileMaterials",materials.ToArray());
        var tileRelay=Behaviour(tile,"TileInteractRelay");Set(tileRelay,"inputController",input);Set(tileRelay,"tileIndex",-1);
        // Optional local guides: opposite edges leave the glyph legible and allow both on a meld.
        var sameKind=Cube("SameKind",new Vector3(0,.56f,-.44f),new Vector3(.84f,.10f,.075f),Mat("Match Bar",new Color(.07f,.20f,.56f)),tile.transform);
        var ownDora=Cube("OwnDora",new Vector3(0,.56f,.39f),new Vector3(.19f,.10f,.13f),Mat("Dora Diamond",new Color(.60f,.12f,.02f)),tile.transform);
        ownDora.transform.localRotation=Quaternion.Euler(0,45,0);
        UnityEngine.Object.DestroyImmediate(sameKind.GetComponent<Collider>());sameKind.SetActive(false);
        UnityEngine.Object.DestroyImmediate(ownDora.GetComponent<Collider>());ownDora.SetActive(false);
        tile.SetActive(false);Set(tiles,"tilePrefab",tile);
        // Personal controls use the same table-centered seat rotation as the hand anchors.
        var seatControls = playtest ? new GameObject("Local Seat Controls") : null;
        var playSettings = playtest ? new GameObject("Playing Settings") : null;
        if (playtest) {
            playSettings.transform.SetParent(seatControls.transform, false);
            Set(boot,"seatControls",seatControls); Set(boot,"playSettings",playSettings);
            playSettings.SetActive(false); seatControls.SetActive(false);
        }
        var seatControlParent = seatControls == null ? null : seatControls.transform;
        var settingsParent = playSettings == null ? null : playSettings.transform;
        if (playtest) {
            // The settings buttons sit on a panel that hangs from the front edge of the table.
            var console=Cube("Settings Panel",new Vector3(-.09f,.58f,-1.285f),new Vector3(2.06f,.42f,.02f),Mat("Settings Panel",new Color(.05f,.11f,.10f)),settingsParent);
            UnityEngine.Object.DestroyImmediate(console.GetComponent<Collider>());
        }
        var lobbyRoot=new GameObject("Lobby Panel");
        var start=Button("Start Match","開始",new Vector3(0,1.1f,-1.23f),button,lobbyRoot.transform);
        // The lobby disappears during play; the local leave control must outlive it.
        var leave=playtest
            ? Button("Leave Seat","退席",new Vector3(-1.06f,1.04f,-1.36f),Mat("Leave",new Color(.52f,.16f,.11f)),seatControlParent,.32f)
            : Button("Leave Seat","退席",new Vector3(.3f,1.1f,-1.23f),button,lobbyRoot.transform);
        if (playtest) start.SetActive(false);
        var startRelay=Behaviour(start,"LobbyButtonRelay");Set(startRelay,"lobbyUI",lobby);Set(startRelay,"buttonType","start");
        var leaveRelay=Behaviour(leave,"LobbyButtonRelay");Set(leaveRelay,"lobbyUI",lobby);Set(leaveRelay,"buttonType","leave");
        if(multi){
            var seatButtons = new GameObject[seats];
            for(int i=0;i<seats;i++){
                float x = playtest ? (i-(seats-1)*.5f)*.25f : -.45f+i*.3f;
                string caption = playtest ? "席"+(i+1)+" に着席" : "席"+(i+1);
                var seat=Button("Seat Button "+i,caption,new Vector3(x,1.0f,-1.23f),button,lobbyRoot.transform,playtest ? .23f : .24f);
                var seatRelay=Behaviour(seat,"LobbyButtonRelay");Set(seatRelay,"lobbyUI",lobby);Set(seatRelay,"buttonType","seat");Set(seatRelay,"slotIndex",i);
                seatButtons[i] = seat;
            }
            Set(lobby, "seatButtons", seatButtons);
        }
        // Multi-human rematch: only a networked table can seat two humans. VRChatLobbyUI shows each
        // button when it applies, so they start hidden.
        if(multi){
            var rematch=new[]{("Rematch Propose","再戦",-.3f,"rematch-propose","rematchProposeButton"),
                ("Rematch Shuffle","席替再戦",-.57f,"rematch-propose-shuffle","rematchProposeShuffleButton"),
                ("Rematch Confirm","再戦同意",.57f,"rematch-confirm","rematchConfirmButton")};
            foreach(var (name,caption,x,type,field) in rematch){
                var g=Button(name,caption,new Vector3(x,1.1f,-1.23f),button,lobbyRoot.transform);
                var relay=Behaviour(g,"LobbyButtonRelay");Set(relay,"lobbyUI",lobby);Set(relay,"buttonType",type);
                Set(lobby,field,g);g.SetActive(false);
            }
        }
        Set(lobby,"lobbyRoot",lobbyRoot);Set(lobby,"startButton",start);Set(lobby,"leaveButton",leave);Set(lobby,"orchestrator",game);
        BuildLobbyLabels(lobby,lobbyRoot.transform,playtest ? seats : 0);leave.SetActive(false);
        var actions=new[]{"draw","discard","pon","chi","kan","riichi","tsumo","ron","abort","kita"};
        var actionButtons=new GameObject[actions.Length];var actionLabels=new TextMeshPro[actions.Length];
        for(int i=0;i<actions.Length;i++){
            var a=Button("Action "+actions[i],actions[i],new Vector3(-.675f+(i%6)*.27f,.93f-(i/6)*.10f,-1.34f),button,seatControlParent);
            var relay=Behaviour(a,"ActionButtonRelay");Set(relay,"inputController",input);Set(relay,"actionType",actions[i]);
            actionButtons[i]=a;actionLabels[i]=a.GetComponentInChildren<TextMeshPro>();a.SetActive(false);
        }
        Set(input,"actionButtons",actionButtons);Set(input,"actionButtonTextMeshes",actionLabels);Set(input,"actionButtonTextUGUIs",new TextMeshProUGUI[actions.Length]);
        var pass=Button("Pass","パス",new Vector3(-.675f+5*.27f,.93f-.10f,-1.34f),button,seatControlParent);
        var passRelay=Behaviour(pass,"PassButtonRelay");Set(passRelay,"inputController",input);Set(input,"passButton",pass);Set(input,"passButtonTextMesh",pass.GetComponentInChildren<TextMeshPro>());pass.SetActive(false);
        // One button per local auto-play switch (0 auto win, 1 skip calls, 2 auto tsumogiri, 3 riichi
        // auto discard), in a row under the action buttons. A green block above a button shows it is on.
        var toggleLabels=new[]{"自動和了","鳴き無視","ツモ切り","リーチ後切"};
        for(int i=0;i<toggleLabels.Length;i++){
            var t=Button("Auto Toggle "+i,toggleLabels[i],new Vector3(-.675f+i*.27f,.73f,-1.34f),button,settingsParent);
            var relay=Behaviour(t,"AutoPlayToggleRelay");Set(relay,"inputController",input);Set(relay,"setting",i);
            var on=Cube("Indicator",new Vector3(0,.9f,0),new Vector3(.4f,.4f,.4f),Mat("AutoOn",new Color(.1f,.7f,.2f)),t.transform);
            UnityEngine.Object.DestroyImmediate(on.GetComponent<Collider>());on.SetActive(false);
            Set(relay,"onIndicator",on);
        }
        // Local information is opened on demand, outside the action/confirmation panels.
        var wait=Button("Wait Advice","待ち確認",new Vector3(.49f,.73f,-1.34f),button,settingsParent);
        var waitRelay=Behaviour(wait,"WaitAdviceButtonRelay");Set(waitRelay,"inputController",input);
        var waitPanel=Panel("Wait Advice Panel",seatControlParent,new Vector3(1.72f,1.42f,-.92f),940,580);
        var waitText=TextField("Wait Advice Text",waitPanel,0,0,932,574,"",27);
        waitText.alignment=TextAlignmentOptions.TopLeft;
        Set(input,"waitAdviceButton",wait);Set(input,"waitAdvicePanel",waitPanel.gameObject);Set(input,"waitAdviceText",waitText);
        wait.SetActive(false);waitPanel.gameObject.SetActive(false);
        var language=Button("Local Language","EN / JP",new Vector3(.78f,.73f,-1.34f),button,settingsParent);
        var languageRelay=Behaviour(language,"LocalLanguageButtonRelay");Set(languageRelay,"bootstrap",boot);
        var guides=Button("Tile Guides","同種 / ドラ",new Vector3(-.96f,.73f,-1.34f),button,settingsParent);
        var guideRelay=Behaviour(guides,"TileGuideButtonRelay");Set(guideRelay,"tileRenderer",tiles);
        var guideOn=Cube("Guide On",new Vector3(0,.9f,0),new Vector3(.4f,.4f,.4f),Mat("AutoOn",new Color(.1f,.7f,.2f)),guides.transform);
        UnityEngine.Object.DestroyImmediate(guideOn.GetComponent<Collider>());guideOn.SetActive(false);
        Set(tiles,"guideIndicator",guideOn);
        // The optional manual discard controls are separate from yes/no input requests.
        var mode=Button("Discard Mode","打牌確認 OFF",new Vector3(-.96f,.63f,-1.34f),button,settingsParent);
        var discard=Button("Confirm Discard","",new Vector3(-.96f,.53f,-1.34f),button,seatControlParent);
        var cancel=Button("Cancel Discard","取消",new Vector3(-.675f,.53f,-1.34f),button,seatControlParent);
        Set(input,"discardModeText",mode.GetComponentInChildren<TextMeshPro>());
        Set(input,"discardConfirm",discard);Set(input,"discardConfirmText",discard.GetComponentInChildren<TextMeshPro>());
        Set(input,"discardCancel",cancel);Set(input,"discardCancelText",cancel.GetComponentInChildren<TextMeshPro>());
        var controls=new[]{mode,discard,cancel};
        for(int i=0;i<controls.Length;i++){
            var control=Behaviour(controls[i],"DiscardControlRelay");Set(control,"inputController",input);Set(control,"operation",i);
        }
        discard.SetActive(false);cancel.SetActive(false);
        // Optional local controls below the option grid. Ordinary collider Interact only.
        var navMode=Button("Navigation Mode","操作補助 OFF",new Vector3(-.405f,.53f,-1.34f),button,settingsParent);
        var strip=new GameObject("Hand Navigation"); if(playtest) strip.transform.SetParent(seatControlParent,false);
        var prev=Button("Previous Choice","<",new Vector3(-.135f,.53f,-1.34f),button,strip.transform);
        var commit=Button("Commit Choice","",new Vector3(.135f,.53f,-1.34f),button,strip.transform);
        var nextChoice=Button("Next Choice",">",new Vector3(.405f,.53f,-1.34f),button,strip.transform);
        var navControls=new[]{navMode,prev,nextChoice,commit};
        for(int i=0;i<navControls.Length;i++){
            var control=Behaviour(navControls[i],"HandNavigationRelay");Set(control,"inputController",input);Set(control,"operation",i);
        }
        Set(input,"navigationStrip",strip);Set(input,"navigationCommit",commit);
        Set(input,"navigationMode",navMode.GetComponentInChildren<TextMeshPro>());
        Set(input,"navigationLabel",commit.GetComponentInChildren<TextMeshPro>());
        commit.SetActive(false);strip.SetActive(false);
        // Local hand edits move positions, not tile identities. No additional tile collider.
        var handOrder=new GameObject("Manual Hand Order"); if(playtest) handOrder.transform.SetParent(seatControlParent,false);
        var orderLabels=new[]{"牌 左","牌 右","自動順"};
        for(int i=0;i<orderLabels.Length;i++){
            var n=Button("Hand Order "+i,orderLabels[i],new Vector3(-.405f+i*.27f,.43f,-1.34f),button,handOrder.transform);
            var control=Behaviour(n,"HandOrderRelay");Set(control,"inputController",input);Set(control,"operation",i);
        }
        Set(input,"handOrderRenderer",tiles);Set(input,"handOrderControls",handOrder);
        handOrder.SetActive(false);
        BuildLocalTileReadings(renderer,seatControlParent,settingsParent,button);
        var conf=new GameObject("Confirm Panel"); if(playtest) conf.transform.SetParent(seatControlParent,false);var confMsg=Label("Confirm Message","",new Vector3(0,1.55f,-1.15f),conf.transform);Set(input,"confirmPanel",conf);Set(input,"confirmMessageMesh",confMsg);
        for(int i=0;i<2;i++){
            var b=Button("Confirm "+i,i==0?"はい":"いいえ",new Vector3(i*.35f-.2f,1.42f,-1.15f),button,conf.transform);
            var relay=Behaviour(b,"ConfirmButtonRelay");Set(relay,"inputController",input);Set(relay,"result",i==0);
        }
        conf.SetActive(false);
        var options=new GameObject("Options Panel"); if(playtest) options.transform.SetParent(seatControlParent,false);var optButtons=new GameObject[16];var optLabels=new TextMeshPro[16];var optRelays=new IUdonEventReceiver[16];
        for(int i=0;i<16;i++){
            var b=Button("Option "+i,i.ToString(),new Vector3(-.39f+(i%4)*.26f,.93f-(i/4)*.10f,-1.34f),button,options.transform,.22f);
            var relay=Behaviour(b,"OptionButtonRelay");Set(relay,"inputController",input);optButtons[i]=b;optLabels[i]=b.GetComponentInChildren<TextMeshPro>();optRelays[i]=relay;
        }
        Set(input,"optionPanel",options);Set(input,"optionButtons",optButtons);Set(input,"optionButtonTextMeshes",optLabels);Set(input,"optionButtonTextUGUIs",new TextMeshProUGUI[16]);Set(input,"optionButtonRelays",optRelays);options.SetActive(false);
        var resultRoot=new GameObject("Result Panel"); if(displays!=null) resultRoot.transform.SetParent(displays,false); var resultControls=resultRoot; if(playtest) { resultControls=new GameObject("Local Result Controls"); resultControls.transform.SetParent(resultRoot.transform,false); Set(boot,"resultControls",resultControls); resultControls.SetActive(false); } var next=Button("Continue","次の局へ",new Vector3(0,.83f,-1.34f),button,resultControls.transform);
        var nextRelay=Behaviour(next,"ResultContinueButtonRelay");Set(nextRelay,"resultDisplay",result);Set(result,"resultRoot",resultRoot);Set(result,"continueButton",next);Set(result,"continueButtonText",next.GetComponentInChildren<TextMeshPro>());BuildResultLabels(result,resultRoot.transform);resultRoot.SetActive(false);
        for(int i=0;i<4;i++){var f=Behaviour("Result Flag "+i,"ResultConfirmationFlag",true);Set(f,"resultDisplay",result);Set(result,"seat"+i+"Flag",f);}
        if(probe) AddTestDriver(lobby,input,start,pass);
        return lobby;
    }
    static void SaveTableScene(string path) {
        RequireArrayFields();
        if (!EditorSceneManager.SaveScene(SceneManager.GetActiveScene(),path))
            throw new IOException("Failed to save " + path);
        AssetDatabase.SaveAssets();
        Debug.Log("Mahjong scene saved: "+path);
    }
    // A serialized array left unassigned reaches TypeUdon as null, and the first loop over it faults.
    static void RequireArrayFields() {
        foreach (var u in UnityEngine.Object.FindObjectsOfType<UdonBehaviour>(true)) {
            var asset = u.programSource as TASMProgramAsset;
            if (asset == null || asset.SerializedProgramAsset == null) continue;
            var program = asset.SerializedProgramAsset.RetrieveProgram();
            foreach (var n in program.SymbolTable.GetExportedSymbols()) {
                // TypeUdon also exports its own "__" symbols; only declared fields are wired by this builder.
                if (n.StartsWith("__", StringComparison.Ordinal)) continue;
                var type = program.Heap.GetHeapVariableType(program.SymbolTable.GetAddressFromSymbol(n));
                if (type != null && type.IsArray && !u.publicVariables.TryGetVariableValue(n, out object value))
                    Debug.LogWarning("Unassigned scene array " + u.name + "." + n);
            }
        }
    }
}
