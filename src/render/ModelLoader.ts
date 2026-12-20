import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  ASSET_MANIFEST,
  type AssetKey,
  type AssetManifestEntry,
  INVADER_ROW_PALETTE,
  computeLoadingProgress,
} from '../core/assetCatalog';

export interface LoadedModels {
  readonly invadersByRow: readonly THREE.Group[];
  readonly barrierPrototype: THREE.Group;
  readonly cockpitPrototype: THREE.Group;
  readonly prototypeGeometries: ReadonlySet<THREE.BufferGeometry>;
  dispose(): void;
}

export type ModelLoadProgressCallback = (progress01: number, label: string) => void;

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
] as const;

export function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    const mats = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : [];
    for (const mat of mats) {
      materials.add(mat);
      const record = mat as unknown as Record<string, unknown>;
      for (const slot of TEXTURE_SLOTS) {
        const tex = record[slot];
        if (tex instanceof THREE.Texture) {
          textures.add(tex);
        }
      }
    }
  });

  for (const tex of textures) {
    tex.dispose();
  }
  for (const mat of materials) {
    mat.dispose();
  }
  for (const geo of geometries) {
    geo.dispose();
  }
}

function validateLoadedScene(scene: THREE.Group, entry: AssetManifestEntry): void {
  let meshCount = 0;
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) {
      return;
    }
    meshCount += 1;
    const geo = mesh.geometry;
    for (const attr of ['position', 'normal', 'uv'] as const) {
      const attribute = geo.getAttribute(attr);
      if (!attribute || attribute.count === 0) {
        throw new Error(`Modelo ${entry.url} sem atributo "${attr}".`);
      }
    }
  });

  if (meshCount === 0) {
    throw new Error(`Modelo ${entry.url} não contém malhas 3D.`);
  }
}

function createAbortError(): Error {
  const err = new Error('Carregamento de modelos cancelado.');
  err.name = 'AbortError';
  return err;
}

export class ModelLoader {
  private disposed = false;

  public async loadAll(
    onProgress?: ModelLoadProgressCallback,
    signal?: AbortSignal,
  ): Promise<LoadedModels> {
    if (this.disposed) {
      throw new Error('ModelLoader já foi descartado.');
    }
    if (signal?.aborted) {
      throw createAbortError();
    }

    const manager = new THREE.LoadingManager();
    const gltfLoader = new GLTFLoader(manager);

    const totalCount = ASSET_MANIFEST.length;
    const totalBytes = ASSET_MANIFEST.reduce((sum, entry) => sum + entry.byteWeight, 0);
    const loadedPerAsset = new Map<AssetKey, number>();
    let completedCount = 0;

    const emitProgress = (label: string): void => {
      if (!onProgress || signal?.aborted || this.disposed) {
        return;
      }
      let loadedBytes = 0;
      for (const value of loadedPerAsset.values()) {
        loadedBytes += value;
      }
      const progress = computeLoadingProgress(loadedBytes, totalBytes, completedCount, totalCount);
      onProgress(progress, label);
    };

    emitProgress('Inicializando ativos 3D...');

    const resolvedGroups = new Map<AssetKey, THREE.Group>();

    try {
      await Promise.all(
        ASSET_MANIFEST.map(async (entry) => {
          if (signal?.aborted || this.disposed) {
            throw createAbortError();
          }

          manager.itemStart(entry.url);
          try {
            const buffer = await this.fetchWithProgress(entry, signal, (bytesLoaded) => {
              loadedPerAsset.set(entry.key, Math.min(bytesLoaded, entry.byteWeight));
              emitProgress(`Carregando ${entry.label}...`);
            });

            if (signal?.aborted || this.disposed) {
              throw createAbortError();
            }

            const gltf = await gltfLoader.parseAsync(buffer, '');

            if (signal?.aborted || this.disposed) {
              disposeObjectTree(gltf.scene);
              throw createAbortError();
            }

            validateLoadedScene(gltf.scene, entry);
            resolvedGroups.set(entry.key, gltf.scene);
            loadedPerAsset.set(entry.key, entry.byteWeight);
            completedCount += 1;
            manager.itemEnd(entry.url);
            emitProgress(`Carregado ${entry.label}`);
          } catch (error) {
            manager.itemError(entry.url);
            throw error;
          }
        }),
      );
    } catch (error) {
      for (const group of resolvedGroups.values()) {
        disposeObjectTree(group);
      }
      resolvedGroups.clear();
      throw error;
    }

    if (signal?.aborted || this.disposed) {
      for (const group of resolvedGroups.values()) {
        disposeObjectTree(group);
      }
      resolvedGroups.clear();
      throw createAbortError();
    }

    const invadersByRow: THREE.Group[] = [];
    for (const rowSpec of INVADER_ROW_PALETTE) {
      const group = resolvedGroups.get(rowSpec.assetKey);
      if (!group) {
        for (const g of resolvedGroups.values()) {
          disposeObjectTree(g);
        }
        throw new Error(`Modelo ausente para fileira ${rowSpec.row}: ${rowSpec.assetKey}`);
      }
      invadersByRow.push(group);
    }

    const barrierPrototype = resolvedGroups.get('barrier_asteroid');
    const cockpitPrototype = resolvedGroups.get('cockpit_frame');
    if (!barrierPrototype || !cockpitPrototype) {
      for (const g of resolvedGroups.values()) {
        disposeObjectTree(g);
      }
      throw new Error('Modelos obrigatórios de barreira ou cockpit não carregados.');
    }

    const prototypeGeometries = new Set<THREE.BufferGeometry>();
    for (const group of resolvedGroups.values()) {
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry) {
          prototypeGeometries.add(mesh.geometry);
        }
      });
    }

    onProgress?.(1, 'Ativos carregados');

    let bundleDisposed = false;
    return {
      invadersByRow,
      barrierPrototype,
      cockpitPrototype,
      prototypeGeometries,
      dispose(): void {
        if (bundleDisposed) {
          return;
        }
        bundleDisposed = true;
        for (const group of resolvedGroups.values()) {
          disposeObjectTree(group);
        }
        resolvedGroups.clear();
      },
    };
  }

  private async fetchWithProgress(
    entry: AssetManifestEntry,
    signal: AbortSignal | undefined,
    onChunk: (bytesLoaded: number) => void,
  ): Promise<ArrayBuffer> {
    const response = await fetch(entry.url, { signal });
    if (!response.ok) {
      throw new Error(`Falha ao carregar ${entry.url} (HTTP ${response.status}).`);
    }

    if (!response.body) {
      const buf = await response.arrayBuffer();
      onChunk(buf.byteLength);
      return buf;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalLoaded = 0;

    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        throw createAbortError();
      }
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value) {
        chunks.push(value);
        totalLoaded += value.byteLength;
        onChunk(totalLoaded);
      }
    }

    const merged = new Uint8Array(totalLoaded);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged.buffer;
  }

  public dispose(): void {
    this.disposed = true;
  }
}
