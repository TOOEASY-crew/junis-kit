# 3D models — loading a .glb in this frame

Use this with the `three-2` skeleton (three.js 0.187.0 through its import map). It works in the chat preview and on the published page.

## Which files

- A 3D model can be used only when its `https://` address ending in `.glb` is in the conversation: a file the user attached, or a result of a generation tool. Never invent or guess an address.
- Generating a model takes one to three minutes. Build the game with boxes and simple shapes first; when the address arrives, swap the model in. Do not wait for it before writing the page.

## Loading

Import the loaders from `three/addons/` and point the decoders at the same three.js version on jsDelivr:

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const LIBS = 'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/';
const draco = new DRACOLoader().setDecoderPath(LIBS + 'draco/gltf/');
const ktx2 = new KTX2Loader().setTranscoderPath(LIBS + 'basis/').detectSupport(renderer);
const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
loader.register(parser => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'image_textures' }; });
```

- The `loader.register(...)` line is not required here any more, but keep it: it loads the PNG and JPEG textures inside a `.glb` through image tags, which also works in pages opened before the frame policy allowed reading `blob:` addresses.
- Put the `import` lines at the top of the module script and the rest in `game.init` (it needs `renderer`; `await` works in a region).
- The loaders start their own workers from `blob:` addresses. Never write `new Worker('https://…')` with a CDN address: it is blocked in this frame.
- Only `three/addons/` and the `LIBS` folder above. Not `examples/js/`, not another three.js version, not `draco_decoder.js` from another host.

## Placing it

Models come in any size and position. Scale to the height you want and stand it on the ground:

```js
async function placeModel(url, height, fallback) {
  try {
    const gltf = await loader.loadAsync(url);
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    model.scale.setScalar(height / (size.y || 1));
    box.setFromObject(model);
    model.position.y -= box.min.y;           // feet on y = 0
    model.position.x -= (box.min.x + box.max.x) / 2;
    model.position.z -= (box.min.z + box.max.z) / 2;
    const holder = new THREE.Group(); holder.add(model);
    holder.position.copy(fallback.position);
    fallback.parent.add(holder); fallback.removeFromParent();
    return holder;
  } catch (e) {
    return fallback;                          // keep the box; the game still works
  }
}
```

- Draw the box stand-in first and keep the game playable while the model loads and if it fails. Do not show an error screen for a missing model.
- Move, rotate and collide with the `holder` (or your own simple shape), not with the model's inner meshes.
- Animated models: `const mixer = new THREE.AnimationMixer(model)`, `mixer.clipAction(gltf.animations[0]).play()`, and `mixer.update(dt)` in `update`.
- Materials from the file are already lit by the scene's lights; add a `HemisphereLight` if the model looks black.

## Budget (phones)

- All model files together at most 15 MB, and at most 300,000 triangles in view. One large model is better than many copies: reuse one loaded model with `model.clone()`, or `InstancedMesh` for many identical simple objects.
- Load each address once and keep the result.

## Sound and music

- A generated sound or music address plays with `<audio src>` or `fetch(url)` → `arrayBuffer()` → `decodeAudioData`, after the first tap (the skeleton's sound unlock). Same rule as images: only addresses that are in the conversation.

## Checks

- `space_check` runs without internet: a page that loads a model is reported as not checked offline. Write the box stand-in so the game itself still runs.
