import * as THREE from 'three/webgpu';
import { float, depth, materialColor, modelScale, normalView, positionGeometry, texture as sampleTexture, uniform, vec2 } from 'three/tsl';
import { makeBinding, type TableMaterial } from './binding';
import { openBinding } from './spine';
import { BAYS, TABLE, bayCentre } from '../layout';
import { W, H, drawPage, pages, type Page } from './pages';

export const BOOK_BAY = bayCentre(BAYS / 2);
const WIDTH = 0.225, HEIGHT = 0.30, DEPTH = 0.019;
const SPINE_WIDTH = 0.020;
const SEGMENTS = 30;
const HALF_FOLD = THREE.MathUtils.degToRad(7.5);
const TOUCH_MARGIN = 0.012; // metres around each half of the held book

export type HeldBookHit = 'left-page' | 'right-page' | 'body' | null;

// A cut paper block has irregular warm seams between leaves. A mipmapped strip
// keeps them visible up close and blends them into paper at carriage distances.
function pageEdgeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#e6d9b9';
  g.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0;
  for (let sheet = 0; y < canvas.height; sheet++) {
    const tone = sheet % 5 === 0 ? '#806e52' : '#b3a385';
    g.strokeStyle = tone;
    g.lineWidth = sheet % 5 === 0 ? 5 : 2;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(35, y + Math.sin(sheet) * 2, 90, y - 1, 128, y + Math.cos(sheet) * 2);
    g.stroke();
    y += 11 + Math.round(2 * Math.sin(sheet * 1.9));
  }
  const edge = new THREE.CanvasTexture(canvas);
  edge.colorSpace = THREE.SRGBColorSpace;
  edge.anisotropy = 4;
  return edge;
}

// Wawa Sensei's segmented page and bone chain, in carriage metres.
function turningLeaf(front: THREE.Material, back: THREE.Material, edge: THREE.Material) {
  const geometry = new THREE.BoxGeometry(WIDTH, HEIGHT, 0.00045, SEGMENTS, 2);
  geometry.translate(WIDTH / 2, 0, 0);
  const pos = geometry.getAttribute('position');
  const indices: number[] = [], weights: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = THREE.MathUtils.clamp(pos.getX(i) * SEGMENTS / WIDTH, 0, SEGMENTS);
    const j = Math.min(Math.floor(x), SEGMENTS - 1);
    indices.push(j, j + 1, 0, 0);
    weights.push(1 - (x - j), x - j, 0, 0);
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const bones = Array.from({ length: SEGMENTS + 1 }, () => new THREE.Bone());
  for (let i = 1; i < bones.length; i++) {
    bones[i].position.x = WIDTH / SEGMENTS;
    bones[i - 1].add(bones[i]);
  }
  const mesh = new THREE.SkinnedMesh(geometry, [edge, edge, edge, edge, front, back]);
  mesh.add(bones[0]);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false;
  return mesh;
}

export function makeTableBook(car: THREE.Group, tableMaterial: TableMaterial) {
  const root = new THREE.Group();
  root.name = 'The Bottle Imp';
  root.position.set((TABLE.x0 + TABLE.x1) / 2, TABLE.top + DEPTH + 0.001, BOOK_BAY);
  root.rotation.x = -Math.PI / 2;
  car.add(root);
  const plane = new THREE.PlaneGeometry(WIDTH, HEIGHT);
  // Held pages share a foreground depth range, so the nearby window and bench
  // cannot slice through them. Leaves still depth-test against each other.
  const depthRange = uniform(1);
  const bookDepth = depth.mul(depthRange);
  const paper = new THREE.MeshBasicNodeMaterial({ color: '#cfbc95' });
  const edgeMap = pageEdgeTexture();
  const cutEdge = sampleTexture(edgeMap, vec2(
    positionGeometry.x.div(WIDTH).add(positionGeometry.y.div(HEIGHT)).add(1).mul(.5),
    positionGeometry.z.div(DEPTH).add(.5).mul(modelScale.z),
  )).rgb;
  const edges = new THREE.MeshBasicNodeMaterial();
  edges.colorNode = cutEdge;
  edges.depthNode = bookDepth;
  const paperOnTable = tableMaterial(cutEdge, float(0));
  const binding = makeBinding(WIDTH / HEIGHT, SPINE_WIDTH / WIDTH, tableMaterial);
  paper.depthNode = binding.front.held.depthNode = binding.plain.held.depthNode = binding.spine.held.depthNode = bookDepth;
  function half(side: number) {
    const hinge = new THREE.Group();
    root.add(hinge);
    // When the front cover turns over, its stamped face is under the left stack.
    const underside = side < 0 ? binding.front.held : binding.plain.held;
    const innerFace = side < 0 ? 0 : 1;
    const block = new THREE.BoxGeometry(WIDTH, HEIGHT, DEPTH);
    // The printed sheet closes the top. Only the right block needs an inner
    // wall, which is the plain leather spine when the book is on the table.
    block.groups = block.groups.filter(g => g.materialIndex !== 4 && !(side < 0 && g.materialIndex === innerFace));
    const position = block.getAttribute('position');
    const folded = position.clone();
    for (let i = 0; i < position.count; i++) {
      if (position.getX(i) * side < 0 && position.getZ(i) < 0) {
        // The leather back fills this bevel and meets the board along this edge.
        folded.setX(i, position.getX(i) + side * SPINE_WIDTH / 2);
      }
    }
    block.morphAttributes.position = [folded];
    const materials = [edges, edges, edges, edges, paper, underside];
    materials[innerFace] = binding.spine.held;
    const stack = new THREE.Mesh(block, materials);
    stack.position.set(side * WIDTH / 2, 0, -DEPTH / 2);
    hinge.add(stack);
    return { hinge, stack };
  }
  const { hinge: leftHinge, stack: leftStack } = half(-1);
  const { hinge: rightHinge, stack: rightStack } = half(1);
  const touchBox = new THREE.Box3(), touchRay = new THREE.Ray(), toHinge = new THREE.Matrix4();
  function nearStack(ray: THREE.Ray, hinge: THREE.Group, stack: typeof leftStack) {
    const x = stack.position.x;
    touchBox.min.set(x - WIDTH / 2, -HEIGHT / 2, -DEPTH * stack.scale.z);
    touchBox.max.set(x + WIDTH / 2, HEIGHT / 2, 0);
    touchBox.expandByScalar(TOUCH_MARGIN);
    return touchRay.copy(ray).applyMatrix4(toHinge.copy(hinge.matrixWorld).invert()).intersectsBox(touchBox);
  }
  const spineGeometry = new THREE.BoxGeometry(SPINE_WIDTH, HEIGHT - 0.001, 1);
  const openSpine = openBinding(HEIGHT);
  const spine = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(spineGeometry, binding.spine.held);
  spine.name = 'Raised leather spine';
  spine.visible = false;
  root.add(spine);
  let spineRelief = 0;
  function updateSpine() {
    const open = leftHinge.visible;
    spine.visible = open || (spineRelief > 0 && !leaf?.visible);
    if (!spine.visible) return;
    // Measure relief outwards from the cover at the two long edges of the strip.
    // Bury its inner face slightly so the strip stays joined at every setting.
    const inset = 0.001;
    const offset = (inset - spineRelief) / 2;
    if (open) {
      spine.geometry = openSpine.geometry;
      spine.scale.setScalar(1);
      spine.rotation.y = 0;
      spine.position.set(0, 0, 0);
      openSpine.fit(SPINE_WIDTH / 2 * leftStack.morphTargetInfluences![0],
        DEPTH * leftStack.scale.z, DEPTH * rightStack.scale.z,
        leftHinge.quaternion, rightHinge.quaternion, spineRelief);
    } else {
      spine.geometry = spineGeometry;
      spine.scale.set((DEPTH - inset) / SPINE_WIDTH, 1, inset + spineRelief);
      spine.rotation.y = Math.PI / 2;
      spine.position.set(offset, 0, -DEPTH / 2);
    }
  }
  function setFold(angle: number) {
    leftHinge.rotation.y = angle;
    rightHinge.rotation.y = -angle;
    const bevel = angle / HALF_FOLD;
    leftStack.morphTargetInfluences![0] = rightStack.morphTargetInfluences![0] = bevel;
  }
  const textures = new Map<number, THREE.CanvasTexture>();
  const plates = new Map<string, { image: HTMLImageElement; ready: Promise<void> }>();
  let turnRequest = 0, waitingForPlate = false;
  let edition: Page[] | undefined;
  function preparePlates(n: number) {
    const left = 2 * n - 1, right = 2 * n;
    const nearby = new Set<string>();
    const visible: Promise<void>[] = [];
    for (let i = left - 2; i <= right + 2; i++) {
      const page = edition?.[i];
      if (page?.kind !== 'plate') continue;
      nearby.add(page.url);
      let plate = plates.get(page.url);
      if (!plate) {
        const image = new Image();
        image.src = page.url;
        // An unavailable illustration still has a readable caption.
        plate = { image, ready: image.decode().catch(() => {}) };
        plates.set(page.url, plate);
      }
      if (i === left || i === right) visible.push(plate.ready);
    }
    for (const url of plates.keys()) {
      if (!nearby.has(url)) plates.delete(url);
    }
    return visible;
  }
  function texture(n: number) {
    const cached = textures.get(n);
    if (cached) return cached;
    const page = edition?.[n];
    const canvas = document.createElement('canvas');
    const scale = page?.kind === 'plate' ? 2048 / H : 1;
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    const g = canvas.getContext('2d')!;
    const image = page?.kind === 'plate' ? plates.get(page.url)?.image : undefined;
    drawPage(g, page, n, image?.naturalWidth ? image : undefined);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    textures.set(n, tex);
    return tex;
  }
  const face = () => {
    const material = new THREE.MeshBasicNodeMaterial({ map: texture(-1), toneMapped: false });
    material.depthNode = bookDepth;
    material.colorNode = materialColor.mul(normalView.x.mul(0.16).add(0.96));
    return material;
  };
  const rightPage = face();
  const left = new THREE.Mesh(plane, face()), right = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(plane, binding.front.held);
  left.position.x = -WIDTH / 2;
  right.position.x = WIDTH / 2;
  leftHinge.add(left);
  rightHinge.add(right);
  leftHinge.visible = false;
  const front = face(), back = face();
  let leaf: ReturnType<typeof turningLeaf> | undefined;
  let spread = 0, target = 0, time = 1;

  function sizeStacks(atSpread: number) {
    // The cut edges grow on the read side as the remaining leaves get thinner.
    const fraction = atSpread / Math.max(1, Math.floor((edition?.length ?? 0) / 2));
    const leftDepth = DEPTH * (.07 * Math.min(1, atSpread) + .86 * fraction);
    const rightDepth = DEPTH - leftDepth;
    leftStack.scale.z = leftDepth / DEPTH;
    leftStack.position.z = -leftDepth / 2;
    rightStack.scale.z = rightDepth / DEPTH;
    rightStack.position.z = -rightDepth / 2;
  }

  function trim(keep: number[]) {
    for (const [n, tex] of textures) {
      if (n === -1 || keep.includes(n)) continue;
      tex.dispose();
      textures.delete(n);
    }
  }
  function rest(n: number) {
    if (!n) {
      turnRequest++;
      waitingForPlate = false;
      plates.clear();
    }
    target = spread = n;
    time = 1;
    if (leaf) leaf.visible = false;
    leftHinge.visible = n > 0;
    left.material.map = n ? texture(2 * n - 1) : texture(-1);
    rightPage.map = n ? texture(2 * n) : texture(-1);
    right.material = n ? rightPage : binding.front.held;
    if (!n) {
      leftStack.scale.z = rightStack.scale.z = 1;
      leftStack.position.z = rightStack.position.z = -DEPTH / 2;
      setFold(0);
    } else {
      sizeStacks(n);
    }
    updateSpine();
    front.map = back.map = texture(-1);
    trim([2 * n - 1, 2 * n]);
  }
  async function turn(n: number) {
    if (!held || closing || waitingForPlate || !edition || n < 1 || n > Math.floor(edition.length / 2) || n === spread || time < 1) return;
    const request = ++turnRequest;
    const visible = preparePlates(n);
    if (visible.length) {
      waitingForPlate = true;
      await Promise.all(visible);
      if (request !== turnRequest) return;
      waitingForPlate = false;
    }
    if (!leaf) {
      leaf = turningLeaf(front, back, paper);
      leaf.position.z = 0.0009;
      root.add(leaf);
    }
    const first = Math.min(n, spread) * 2;
    leaf.material[4] = first === 0 ? binding.front.held : front;
    if (first > 0) front.map = texture(first);
    back.map = texture(first + 1);
    left.material.map = texture(first - 1);
    rightPage.map = texture(first + 2);
    right.material = rightPage;
    leftHinge.visible = first > 0;
    // The inside cover emerges from the spine as the closed book opens.
    leaf.visible = true;
    updateSpine();
    leaf.skeleton.bones[0].rotation.y = n > spread ? 0 : -Math.PI;
    target = n;
    time = 0;
  }
  const homePosition = root.position.clone(), homeRotation = root.quaternion.clone();
  const fromPosition = new THREE.Vector3(), fromRotation = new THREE.Quaternion();
  const hand = new THREE.Vector3(), orientation = new THREE.Quaternion();
  const bookCentreOffset = new THREE.Vector3();
  const cameraRotation = new THREE.Quaternion(), spin = new THREE.Euler(0, 0, 0, 'YXZ');
  let held = false, travel = 1, fromDepth = 1;
  let yaw = 0, pitch = 0;
  let examining = false, closing = false;
  let fromFold = 0, fromLeftDepth = 0, fromRightDepth = DEPTH;
  function putDown() {
    fromFold = leftHinge.rotation.y;
    fromLeftDepth = leftStack.scale.z * DEPTH;
    fromRightDepth = rightStack.scale.z * DEPTH;
    moveToHand(false);
  }
  const heldBlock = rightStack.material;
  const tableBlock = [paperOnTable, binding.spine.table, paperOnTable, paperOnTable, paperOnTable, binding.plain.table];
  function useTableMaterials() {
    right.material = binding.front.table;
    rightStack.material = tableBlock;
    spine.material = binding.spine.table;
  }
  useTableMaterials();
  function moveToHand(pickup: boolean) {
    held = pickup;
    fromDepth = depthRange.value;
    if (pickup) {
      closing = false;
      right.material = binding.front.held;
      rightStack.material = heldBlock;
      spine.material = binding.spine.held;
    }
    travel = 0;
    fromPosition.copy(root.position);
    fromRotation.copy(root.quaternion);
  }
  function reset() {
    held = closing = false;
    travel = depthRange.value = 1;
    root.position.copy(homePosition);
    root.quaternion.copy(homeRotation);
    rest(0);
    examining = false;
    useTableMaterials();
  }
  return {
    hitCover(ray: THREE.Raycaster) {
      if (held || travel < 1) return undefined;
      root.updateWorldMatrix(true, true);
      return ray.intersectObjects(spine.visible ? [right, rightStack, spine] : [right, rightStack], false)[0];
    },
    examine() {
      examining = true;
      yaw = pitch = 0;
      spin.set(0, 0, 0);
      moveToHand(true);
    },
    setBinding(reliefMm: number, grainSize: number) {
      binding.grainSize.value = grainSize;
      spineRelief = reliefMm / 1000;
      updateSpine();
    },
    get canTurn() { return held && !closing && !waitingForPlate && time === 1; },
    get spread() { return target; },
    get lastSpread() { return Math.floor((edition?.length ?? 0) / 2); },
    plateImage(url: string) { return plates.get(url)?.image; },
    open() {
      examining = false;
      edition = pages();
      yaw = pitch = 0;
      spin.set(0, 0, 0);
      moveToHand(true);
      return turn(1);
    },
    close() {
      if (closing || !held) return;
      closing = true;
      turnRequest++;
      waitingForPlate = false;
      // Let a moving leaf land before the reader folds the book shut.
      if (time === 1) putDown();
    },
    reset,
    rotate(dx: number, dy: number) {
      yaw += dx * Math.PI * 1.4;
      pitch = THREE.MathUtils.clamp(pitch + dy * Math.PI * 0.55, -Math.PI / 5, Math.PI / 5);
    },
    heldBookHit(ray: THREE.Raycaster, touch: boolean): HeldBookHit {
      root.updateWorldMatrix(true, true);
      const surfaces: THREE.Object3D[] = [right, rightStack];
      if (leftHinge.visible) surfaces.push(left, leftStack);
      if (spine.visible) surfaces.push(spine);
      if (leaf?.visible) {
        leaf.computeBoundingSphere();
        surfaces.push(leaf);
      }
      const nearest = ray.intersectObjects(surfaces, false)[0]?.object;
      if (nearest === left) return 'left-page';
      if (nearest === right && right.material === rightPage) return 'right-page';
      if (nearest) return 'body';
      // A near miss can grab an edge-on book, but only an exact page hit turns a leaf.
      if (touch && (nearStack(ray.ray, rightHinge, rightStack) ||
        (leftHinge.visible && nearStack(ray.ray, leftHinge, leftStack)))) return 'body';
      return null;
    },
    turn,
    update(dt: number, camera: THREE.PerspectiveCamera) {
      if (!held && travel === 1) return;
      travel = Math.min(1, travel + dt / (held ? .45 : .65));
      const t = THREE.MathUtils.smoothstep(travel, 0, 1);
      if (held) {
        if (!examining && (travel < 1 || leftHinge.rotation.y !== HALF_FOLD)) {
          setFold(HALF_FOLD * t);
          if (leftHinge.visible) updateSpine();
        }
        const tan = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2);
        const distance = Math.max(HEIGHT / 0.60, 2 * WIDTH / (camera.aspect * 0.88)) / (2 * tan);
        spin.y = THREE.MathUtils.damp(spin.y, yaw, 18, dt);
        spin.x = THREE.MathUtils.damp(spin.x, pitch - 0.10, 18, dt);
        // Allow for the edge swinging toward the eye as the book rotates.
        const edgeDepth = WIDTH * Math.min(1, Math.abs(Math.sin(spin.y)) + Math.sin(HALF_FOLD)) + HEIGHT / 2 * Math.abs(Math.sin(spin.x));
        hand.set(0, -0.17 * distance * tan, -distance - edgeDepth);
        camera.localToWorld(hand);
        car.worldToLocal(hand);
        car.getWorldQuaternion(orientation).invert()
          .multiply(camera.getWorldQuaternion(cameraRotation))
          .multiply(cameraRotation.setFromEuler(spin));
        if (examining) {
          // Rotate the closed volume about its centre instead of its hinge.
          hand.sub(bookCentreOffset.set(WIDTH / 2, 0, -DEPTH / 2).applyQuaternion(orientation));
        }
        root.position.lerpVectors(fromPosition, hand, t);
        root.quaternion.slerpQuaternions(fromRotation, orientation, t);
      } else {
        root.position.lerpVectors(fromPosition, homePosition, t);
        root.quaternion.slerpQuaternions(fromRotation, homeRotation, t);
        if (leftHinge.visible) {
          // Fold the visible spread around the gutter as the hand lowers the book.
          // The turned leaves settle into the closed right stack at the end.
          setFold(fromFold * (1 - t));
          leftHinge.rotation.y = THREE.MathUtils.lerp(fromFold, Math.PI, t);
          const leftDepth = fromLeftDepth * (1 - t);
          const rightDepth = THREE.MathUtils.lerp(fromRightDepth, DEPTH, t);
          leftStack.scale.z = Math.max(.001, leftDepth / DEPTH);
          leftStack.position.z = -leftDepth / 2;
          rightStack.scale.z = rightDepth / DEPTH;
          rightStack.position.z = -rightDepth / 2;
          updateSpine();
        }
        if (travel === 1) {
          rest(0);
          closing = examining = false;
          useTableMaterials();
        }
      }
      depthRange.value = THREE.MathUtils.lerp(fromDepth, held ? 0.04 : 1, t);
      if (!leaf || time >= 1) return;
      time = Math.min(1, time + dt / 0.60);
      const eased = THREE.MathUtils.smoothstep(time, 0, 1);
      const phase = target > spread ? eased : 1 - eased;
      const curl = Math.sin(Math.PI * phase);
      const bones = leaf.skeleton.bones;
      bones[0].rotation.y = THREE.MathUtils.lerp(rightHinge.rotation.y, -Math.PI + leftHinge.rotation.y, phase) + 0.72 * curl;
      for (let i = 1; i < bones.length; i++) {
        const t = i / SEGMENTS;
        bones[i].rotation.y = -0.09 * Math.sin(t * Math.PI) * curl;
        bones[i].rotation.x = i > 8 ? 0.012 * Math.sin(t * Math.PI - 0.5) * curl : 0;
      }
      sizeStacks(THREE.MathUtils.lerp(spread, target, eased));
      updateSpine();
      if (time === 1) {
        rest(target);
        if (closing) putDown();
      }
    },
    dispose() {
      turnRequest++;
      plates.clear();
      root.removeFromParent();
      leaf?.skeleton.dispose(); leaf?.geometry.dispose();
      for (const t of textures.values()) t.dispose();
      textures.clear();
      binding.dispose();
      edges.dispose();
      edgeMap.dispose();
      spineGeometry.dispose();
      openSpine.geometry.dispose();
      leftStack.geometry.dispose();
      rightStack.geometry.dispose();
      for (const m of [paperOnTable, paper, left.material, rightPage, front, back]) m.dispose();
      plane.dispose();
    },
  };
}

export type TableBook = ReturnType<typeof makeTableBook>;
