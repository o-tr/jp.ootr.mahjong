using System;
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;
using VRC.Udon;

// Build immutable tile meshes once. All variants share a single material; no
// runtime renderer material clone, texture transform, repair or shader is needed.
public static partial class MahjongSoloScene {
    const string TileAtlasPath = Root + "/Art/tile-atlas.png";
    const string TileAtlasMeshes = Root + "/Meshes/TileAtlas";
    const int AtlasWidth = 1920, AtlasHeight = 768, CellStride = 192, FaceWidth = 144;

    static bool TryBuildTileAtlas(UdonBehaviour tiles, GameObject tile, List<string> codes) {
        var importer = AssetImporter.GetAtPath(TileAtlasPath) as TextureImporter;
        if (importer == null) return false; // Existing scenes can retain their authored art.
        if (importer.textureType != TextureImporterType.Default || importer.mipmapEnabled ||
            importer.filterMode != FilterMode.Bilinear || importer.wrapMode != TextureWrapMode.Clamp ||
            importer.textureCompression != TextureImporterCompression.Uncompressed ||
            importer.npotScale != TextureImporterNPOTScale.None || importer.maxTextureSize != 2048) {
            importer.textureType = TextureImporterType.Default;
            importer.mipmapEnabled = false; // Never sample a neighboring tile in a lower mip.
            importer.filterMode = FilterMode.Bilinear;
            importer.wrapMode = TextureWrapMode.Clamp;
            importer.textureCompression = TextureImporterCompression.Uncompressed;
            importer.npotScale = TextureImporterNPOTScale.None;
            importer.maxTextureSize = 2048;
            importer.SaveAndReimport();
        }
        var texture = AssetDatabase.LoadAssetAtPath<Texture2D>(TileAtlasPath);
        if (texture == null || texture.width != AtlasWidth || texture.height != AtlasHeight)
            throw new InvalidOperationException("Expected the 1920×768 mahjong tile sheet: " + TileAtlasPath);

        Directory.CreateDirectory(TileAtlasMeshes);
        AssetDatabase.Refresh();
        var material = Mat("Tile Atlas", Color.white, texture);
        material.mainTextureScale = Vector2.one;
        material.mainTextureOffset = Vector2.zero;
        EditorUtility.SetDirty(material);
        var templates = new GameObject("Tile Atlas Templates").transform;
        templates.SetParent(tile.transform.parent, false);
        var visuals = new List<GameObject>();
        foreach (var code in codes) visuals.Add(TileVisual(templates, material, code));
        visuals.Add(TileVisual(templates, material, "blank"));
        visuals.Add(TileVisual(templates, material, "back"));
        Set(tiles, "tileAtlasVisuals", visuals.ToArray());
        // Keep the tile's existing collider, relays and child controls. Its
        // active visual is attached by the same renderer that places the tile.
        tile.GetComponent<Renderer>().enabled = false;
        return true;
    }

    static Rect TileFaceUV(string code) {
        if (code == "blank") return AtlasSwatch(840, 96); // Ivory center of white dragon.
        if (code == "back") return AtlasSwatch(1818, 576); // Flat green swatch at lower right.
        int row, col;
        if (code == "0m") { row = 0; col = 7; }
        else if (code == "0s") { row = 0; col = 8; }
        else if (code == "0p") { row = 0; col = 9; }
        else if (code.Length == 2 && code[0] >= '1' && code[0] <= '9') {
            col = code[0] - '1';
            switch (code[1]) {
                case 'z': row = 0; if (col >= 7) throw new ArgumentException(code); break;
                case 'm': row = 1; break;
                case 's': row = 2; break;
                case 'p': row = 3; break;
                default: throw new ArgumentException(code);
            }
        } else throw new ArgumentException(code);
        float x = col * CellStride, y = row * CellStride;
        // The artwork is only 144 pixels wide inside its 192 px grid cell.
        // Convert top-origin pixels to Unity UVs, staying inside texel centers.
        return Rect.MinMaxRect(
            (x + .5f) / AtlasWidth, 1f - (y + CellStride - .5f) / AtlasHeight,
            (x + FaceWidth - .5f) / AtlasWidth, 1f - (y + .5f) / AtlasHeight);
    }

    static Rect AtlasSwatch(int x, int y) {
        var u = (x + .5f) / AtlasWidth;
        var v = 1f - (y + .5f) / AtlasHeight;
        return Rect.MinMaxRect(u, v, u, v);
    }

    static GameObject TileVisual(Transform parent, Material shared, string code) {
        var name = "TileFace_" + code;
        var path = TileAtlasMeshes + "/" + name + ".asset";
        var generated = TileAtlasMesh(TileFaceUV(code));
        generated.name = name;
        var mesh = AssetDatabase.LoadAssetAtPath<Mesh>(path);
        if (mesh == null) {
            mesh = generated;
            AssetDatabase.CreateAsset(mesh, path);
        } else {
            EditorUtility.CopySerialized(generated, mesh);
            UnityEngine.Object.DestroyImmediate(generated);
            EditorUtility.SetDirty(mesh);
        }
        var visual = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
        visual.transform.SetParent(parent, false);
        visual.GetComponent<MeshFilter>().sharedMesh = mesh;
        visual.GetComponent<MeshRenderer>().sharedMaterial = shared;
        visual.SetActive(false);
        return visual;
    }

    static Mesh TileAtlasMesh(Rect face) {
        var points = new List<Vector3>();
        var uv = new List<Vector2>();
        var tris = new List<int>();
        void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Rect region) {
            int n = points.Count;
            points.Add(a); points.Add(b); points.Add(c); points.Add(d);
            uv.Add(new Vector2(region.xMin, region.yMin));
            uv.Add(new Vector2(region.xMin, region.yMax));
            uv.Add(new Vector2(region.xMax, region.yMax));
            uv.Add(new Vector2(region.xMax, region.yMin));
            tris.Add(n); tris.Add(n + 1); tris.Add(n + 2);
            tris.Add(n); tris.Add(n + 2); tris.Add(n + 3);
        }
        var green = AtlasSwatch(1818, 576);
        var ivory = AtlasSwatch(840, 96);
        Quad(new Vector3(-.5f,.5f,-.5f), new Vector3(-.5f,.5f,.5f),
             new Vector3(.5f,.5f,.5f), new Vector3(.5f,.5f,-.5f), face);
        Quad(new Vector3(-.5f,-.5f,.5f), new Vector3(-.5f,-.5f,-.5f),
             new Vector3(.5f,-.5f,-.5f), new Vector3(.5f,-.5f,.5f), green);
        var corners = new[] {
            new Vector3(-.5f,-.5f,-.5f), new Vector3(.5f,-.5f,-.5f),
            new Vector3(.5f,-.5f,.5f), new Vector3(-.5f,-.5f,.5f),
        };
        var seam = Vector3.up * .32f;
        for (int i = 0; i < corners.Length; i++) {
            var a = corners[i];
            var b = corners[(i+1) % corners.Length];
            Quad(a, a+seam, b+seam, b, green);
            Quad(a+seam, a+Vector3.up, b+Vector3.up, b+seam, ivory);
        }
        var result = new Mesh();
        result.SetVertices(points);
        result.SetUVs(0, uv);
        result.SetTriangles(tris, 0);
        result.RecalculateNormals();
        return result;
    }
}
