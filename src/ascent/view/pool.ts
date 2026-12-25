/** An instanced model, refilled from scratch whenever it changes. Stands on the inside of a drum: the shaft's, or the hangar's. */
import * as THREE from 'three';
import { R } from '../sim';

const { sin, cos } = Math;
export class Pool {
  mesh: THREE.InstancedMesh; n = 0;
  private m: Float32Array; private c: Float32Array;
  /** rad, cy: the drum's radius and the height of its axis. */
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly cap: number, shadow = false, private rad = R, private cy = 0) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap); this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.castShadow = this.mesh.receiveShadow = shadow; this.mesh.count = 0;
    this.m = this.mesh.instanceMatrix.array as Float32Array; this.c = this.mesh.instanceColor!.array as Float32Array;
  }
  /** Stand it on the wall at angle a, h in from the wall, at world z. */
  wall(a: number, h: number, z: number, sx: number, sy: number, sz: number, r = 1, g = 1, b = 1): void {
    if (this.n >= this.cap) return;
    const i = this.n * 16, s = sin(a), c = cos(a), m = this.m, R = this.rad;
    m[i] = c * sx; m[i + 1] = s * sx; m[i + 2] = 0; m[i + 3] = 0; m[i + 4] = -s * sy; m[i + 5] = c * sy; m[i + 6] = 0; m[i + 7] = 0; m[i + 8] = 0; m[i + 9] = 0; m[i + 10] = sz; m[i + 11] = 0; m[i + 12] = (R - h) * s; m[i + 13] = this.cy - (R - h) * c; m[i + 14] = z; m[i + 15] = 1;
    this.tint(r, g, b);
  }
  put(x: THREE.Matrix4, r = 1, g = 1, b = 1): void { if (this.n >= this.cap) return; x.toArray(this.m, this.n * 16); this.tint(r, g, b); }
  private tint(r: number, g: number, b: number): void { const i = this.n * 3; this.c[i] = r; this.c[i + 1] = g; this.c[i + 2] = b; this.n++; }
  begin(): void { this.n = 0; }
  end(): void {
    this.mesh.count = this.n; this.mesh.visible = this.n > 0;
    const a = this.mesh.instanceMatrix, c = this.mesh.instanceColor!;
    a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 16); a.needsUpdate = true; c.clearUpdateRanges(); c.addUpdateRange(0, this.n * 3); c.needsUpdate = true;
  }
}
