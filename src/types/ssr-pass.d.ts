declare module 'three/addons/postprocessing/SSRPass.js' {
  import * as THREE from 'three';
  import { Pass } from 'three/addons/postprocessing/Pass.js';

  export interface SSRPassParameters {
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.Camera;
    width?: number;
    height?: number;
    groundReflector?: THREE.Object3D | null;
    selects?: THREE.Object3D[];
    isPerspectiveCamera?: boolean;
    bouncing?: boolean;
    morphTargets?: boolean;
  }

  export class SSRPass extends Pass {
    camera: THREE.Camera;
    scene: THREE.Scene;
    selects: THREE.Object3D[];
    thickness: number;
    infiniteThick: boolean;
    maxDistance: number;
    opacity: number;
    constructor(params: SSRPassParameters);
    setSize(width: number, height: number): void;
  }
}
