import * as THREE from 'three';
import type { GameState } from '@station-blackout/shared';

export interface VisualOptions {
  playerId?: string;
  reducedMotion?: boolean;
}

export interface Visual {
  update(state: GameState): void;
  scan(): void;
  dispose(): void;
}

/** Create only on demand; WebGL errors are intentionally propagated to the UI. */
export function createVisual(container: HTMLElement, options: VisualOptions = {}): Visual {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  let resizeObserver: ResizeObserver | undefined;
  let cleanupListeners = (): void => {};
  let disposed = false;
  let contextLost = false;
  let scanTimer: ReturnType<typeof setTimeout> | undefined;
  const previousPosition = container.style.position;
  let changedPosition = false;

  try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.setAttribute('aria-hidden', 'true');
    if (window.getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
      changedPosition = true;
    }
    Object.assign(renderer.domElement.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block',
    });
    container.appendChild(renderer.domElement);

    const geometry = <T extends THREE.BufferGeometry>(value: T): T => {
      geometries.push(value);
      return value;
    };
    const material = <T extends THREE.Material>(value: T): T => {
      materials.push(value);
      return value;
    };
    const box = geometry(new THREE.BoxGeometry(1, 1, 1));
    const wallMaterial = material(new THREE.MeshStandardMaterial({ color: 0x566774, roughness: 0.9 }));
    const floorMaterial = material(new THREE.MeshStandardMaterial({ color: 0x34414b, roughness: 1 }));
    const obstacleMaterial = material(new THREE.MeshStandardMaterial({ color: 0x48545a, roughness: 0.85 }));
    const upgradeMaterial = material(new THREE.MeshStandardMaterial({ color: 0x8c7855, roughness: 0.8 }));
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020407);
    const fog = new THREE.Fog(0x020407, 3, 6);
    scene.fog = fog;
    const camera = new THREE.PerspectiveCamera(65, 1, 0.05, 6);
    const world = new THREE.Group();
    const obstacles = new THREE.Group();
    const upgrades = new THREE.Group();
    scene.add(world, obstacles, upgrades);
    const ambient = new THREE.AmbientLight(0xd0dce8, 1.0);
    const lamp = new THREE.SpotLight(0xdce9ef, 30, 6, Math.PI / 5, 0.6, 1.4);
    const lampTarget = new THREE.Object3D();
    lamp.target = lampTarget;
    scene.add(ambient, lamp, lampTarget);

    const addBox = (
      group: THREE.Group,
      x: number, y: number, z: number, width: number, height: number, depth: number,
      surface: THREE.Material,
    ): void => {
      const mesh = new THREE.Mesh(box, surface);
      mesh.position.set(x, y, z);
      mesh.scale.set(width, height, depth);
      group.add(mesh);
    };

    let wallMesh: THREE.InstancedMesh | undefined;
    let previousMap: GameState['map'] | undefined;
    const makeMap = (map: GameState['map']): void => {
      wallMesh?.dispose();
      world.clear();
      obstacles.clear();
      const { minX, maxX, minZ, maxZ } = map.bounds;
      const regions = [...map.rooms, ...map.corridors];
      const walkable = (x: number, z: number): boolean =>
        regions.some(({ bounds }) =>
          x >= bounds.minX && x < bounds.maxX && z >= bounds.minZ && z < bounds.maxZ);
      addBox(world, (minX + maxX) / 2, -0.1, (minZ + maxZ) / 2, maxX - minX, 0.2, maxZ - minZ, floorMaterial);
      addBox(world, (minX + maxX) / 2, 3.1, (minZ + maxZ) / 2, maxX - minX, 0.2, maxZ - minZ, wallMaterial);
      const walls: THREE.Matrix4[] = [];
      const wallMatrix = (x: number, z: number, width: number, depth: number): void => {
        const matrix = new THREE.Matrix4().makeScale(width, 3, depth);
        matrix.setPosition(x, 1.5, z);
        walls.push(matrix);
      };
      for (let x = Math.floor(minX); x < maxX; x++) {
        for (let z = Math.floor(minZ); z < maxZ; z++) {
          if (!walkable(x + 0.5, z + 0.5)) continue;
          if (!walkable(x - 0.5, z + 0.5)) wallMatrix(x, z + 0.5, 0.12, 1);
          if (!walkable(x + 1.5, z + 0.5)) wallMatrix(x + 1, z + 0.5, 0.12, 1);
          if (!walkable(x + 0.5, z - 0.5)) wallMatrix(x + 0.5, z, 1, 0.12);
          if (!walkable(x + 0.5, z + 1.5)) wallMatrix(x + 0.5, z + 1, 1, 0.12);
        }
      }
      wallMesh = new THREE.InstancedMesh(box, wallMaterial, walls.length);
      walls.forEach((matrix, index) => wallMesh!.setMatrixAt(index, matrix));
      wallMesh.instanceMatrix.needsUpdate = true;
      world.add(wallMesh);
      for (const { bounds } of map.obstacles) {
        addBox(obstacles, (bounds.minX + bounds.maxX) / 2, 0.6, (bounds.minZ + bounds.maxZ) / 2,
          bounds.maxX - bounds.minX, 1.2, bounds.maxZ - bounds.minZ, obstacleMaterial);
      }
    };
    const upgradeMeshes = new Map<string, THREE.Mesh>();
    let emergency = false;
    let scanActive = false;
    let lastScan = -Infinity;
    let lastRenderTick = -Infinity;
    let latestTick = 0;
    let width = 1;
    let height = 1;
    const setLighting = (): void => {
      ambient.intensity = scanActive ? (emergency ? 0.7 : 1.2) : (emergency ? 0.18 : 1);
      lamp.intensity = scanActive ? 14 : (emergency ? 5 : 14);
    };
    const render = (): void => {
      if (disposed || contextLost) return;
      const slitHeight = emergency ? Math.max(1, Math.round(height * 0.25)) : height;
      const bottom = emergency ? Math.floor((height - slitHeight) / 2) : 0;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setScissorTest(false);
      renderer.setClearColor(0x020407, 1);
      renderer.clear();
      renderer.setViewport(0, 0, width, height);
      renderer.setScissor(0, bottom, width, slitHeight);
      renderer.setScissorTest(true);
      renderer.render(scene, camera);
      renderer.setScissorTest(false);
      lastRenderTick = latestTick;
    };
    const resize = (): void => {
      if (disposed) return;
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      renderer.setSize(width, height, false);
      render();
    };
    const onContextLost = (event: Event): void => {
      event.preventDefault();
      contextLost = true;
    };
    cleanupListeners = () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', resize);
    }
    resize();

    return {
      update(state: GameState): void {
        if (disposed) return;
        if (contextLost || renderer.getContext().isContextLost()) {
          throw new Error('The WebGL context was lost');
        }
        const player = options.playerId
          ? state.players.find(item => item.id === options.playerId)
          : state.players[0];
        const wasEmergency = emergency;
        if (state.phase === 'prep' || state.phase === 'klaxon') emergency = false;
        if (state.phase === 'emergency' || state.phase === 'practice') emergency = true;
        latestTick = state.tick;
        const visible = player !== undefined;
        if (state.map !== previousMap) {
          makeMap(state.map);
          previousMap = state.map;
        }
        const remainingUpgrades = new Set<string>();
        for (const item of state.upgrades) {
          if (item.collected) continue;
          remainingUpgrades.add(item.id);
          let mesh = upgradeMeshes.get(item.id);
          if (!mesh) {
            mesh = new THREE.Mesh(box, upgradeMaterial);
            mesh.scale.set(0.45, 0.45, 0.45);
            upgrades.add(mesh);
            upgradeMeshes.set(item.id, mesh);
          }
          mesh.position.set(item.position[0], 0.225, item.position[2]);
        }
        for (const [id, mesh] of upgradeMeshes) {
          if (!remainingUpgrades.has(id)) {
            upgrades.remove(mesh);
            upgradeMeshes.delete(id);
          }
        }
        world.visible = visible;
        obstacles.visible = visible;
        upgrades.visible = visible;
        if (player) {
          const range = player.scanRange >= 12 ? 12 : 6;
          fog.near = range * 0.5;
          fog.far = range;
          camera.far = range;
          lamp.distance = range;
          const x = player.position[0];
          const z = player.position[2];
          const dx = Math.sin(player.heading);
          const dz = -Math.cos(player.heading);
          camera.position.set(x, 1.4, z);
          camera.lookAt(x + dx, 1.4, z + dz);
          lamp.position.copy(camera.position);
          lampTarget.position.set(x + dx, 1.4, z + dz);
        }
        setLighting();
        if (state.tick < lastRenderTick) lastRenderTick = -Infinity;
        if (!emergency || wasEmergency !== emergency || state.tick - lastRenderTick >= 20 || !visible) {
          render();
        }
      },
      scan(): void {
        if (disposed || contextLost) return;
        const now = performance.now();
        if (now - lastScan < 1000) return;
        lastScan = now;
        scanActive = true;
        setLighting();
        render();
        scanTimer = setTimeout(() => {
          scanActive = false;
          setLighting();
          render();
        }, 350);
      },
      dispose(): void {
        if (disposed) return;
        disposed = true;
        if (scanTimer !== undefined) clearTimeout(scanTimer);
        cleanupListeners();
        wallMesh?.dispose();
        geometries.forEach(item => item.dispose());
        materials.forEach(item => item.dispose());
        renderer.dispose();
        renderer.domElement.remove();
        if (changedPosition) container.style.position = previousPosition;
      },
    };
  } catch (error) {
    cleanupListeners();
    geometries.forEach(item => item.dispose());
    materials.forEach(item => item.dispose());
    renderer.dispose();
    renderer.domElement.remove();
    if (changedPosition) container.style.position = previousPosition;
    throw error;
  }
}
