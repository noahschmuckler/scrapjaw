/**
 * Every solid thing in ASCENT is built here, out of code: no model files, no textures.
 *
 * Parts are merged into one geometry per model with three extra bits per vertex: a colour, how strongly it glows,
 * and a blink phase. One hull material draws them all and adds the surface: panel seams, rivets, rust and edge wear.
 *
 * Local axes: x runs round the shaft, y points in toward its axis, z points down toward the planet (and the player).
 */
import * as THREE from 'three';

export const INK = {
  steel: 0x9a9a92, pale: 0xc4c2b8, dark: 0x3f4245, black: 0x14171b, gun: 0x55585c,
  rust: 0x7d4a30, ochre: 0xa3673a, girder: 0x86563a, primer: 0x9c4f35,
  hazard: 0xf2b51d, teal: 0x2f7f7c, orange: 0xd9632a, bone: 0xd8d2c0,
  cyan: 0x5ef2ff, amber: 0xffa83d, red: 0xff3355, green: 0x59ff9c, warm: 0xffd9a0, magenta: 0xff2e8c,
};

export const SHADER = {
  noise: `
float hash1(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float vnoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(hash1(i),hash1(i+vec3(1,0,0)),f.x),mix(hash1(i+vec3(0,1,0)),hash1(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash1(i+vec3(0,0,1)),hash1(i+vec3(1,0,1)),f.x),mix(hash1(i+vec3(0,1,1)),hash1(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){return vnoise(p)*.55+vnoise(p*2.1)*.28+vnoise(p*4.3)*.17;}`,
};

type Opt = { r?: [number, number, number]; glow?: number; blink?: number; c?: number };

/** Collects parts into one merged, flat-shaded geometry. */
export class Build {
  private pos: number[] = []; private nor: number[] = []; private col: number[] = []; private glo: number[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  get tris(): number { return this.pos.length / 9; }
  /** Everything added inside fn is placed at (x, y, z), turned and scaled. */
  at(x: number, y: number, z: number, fn: () => void, r: [number, number, number] = [0, 0, 0], s: number | [number, number, number] = 1): this {
    const sc = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), sc);
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(m));
    fn(); this.stack.pop();
    return this;
  }
  add(g: THREE.BufferGeometry, x: number, y: number, z: number, color: number, o: Opt = {}): this {
    const q = g.index ? g.toNonIndexed() : g, m = this.stack[this.stack.length - 1].clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.r ?? [0, 0, 0]))), new THREE.Vector3(1, 1, 1)));
    const p = q.attributes.position, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3(), k = new THREE.Color(color), flip = m.determinant() < 0;
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i).applyMatrix4(m); b.fromBufferAttribute(p, i + (flip ? 2 : 1)).applyMatrix4(m); c.fromBufferAttribute(p, i + (flip ? 1 : 2)).applyMatrix4(m);
      n.subVectors(b, a).cross(e.subVectors(c, a));
      if (n.lengthSq() < 1e-14) continue;
      n.normalize();
      for (const v of [a, b, c]) { this.pos.push(v.x, v.y, v.z); this.nor.push(n.x, n.y, n.z); this.col.push(k.r, k.g, k.b); this.glo.push(o.glow ?? 0, o.blink ?? 0); }
    }
    return this;
  }
  /** A box with chamfered edges, so that every edge catches a light. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, o: Opt = {}): this { return this.add(o.c === 0 ? new THREE.BoxGeometry(w, h, d) : chamfer(w, h, d, o.c ?? Math.min(w, h, d) * 0.12), x, y, z, color, o); }
  /** Cylinder lying along z unless turned. */
  tube(r0: number, r1: number, len: number, x: number, y: number, z: number, color: number, o: Opt & { n?: number; open?: boolean } = {}): this {
    const g = new THREE.CylinderGeometry(r1, r0, len, o.n ?? 12, 1, o.open ?? false); g.rotateX(-Math.PI / 2);
    return this.add(g, x, y, z, color, o);
  }
  ring(R: number, r: number, x: number, y: number, z: number, color: number, o: Opt & { n?: number; arc?: number; m?: number } = {}): this { return this.add(new THREE.TorusGeometry(R, r, o.m ?? 6, o.n ?? 20, o.arc ?? Math.PI * 2), x, y, z, color, o); }
  /** A strut from one point to another. */
  bar(a: [number, number, number], b: [number, number, number], t: number, color: number, o: Opt = {}): this {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.BoxGeometry(t, t, d.length());
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.normalize()));
    const m = A.add(B).multiplyScalar(0.5);
    return this.add(g, m.x, m.y, m.z, color, o);
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glo, 2));
    g.computeBoundingSphere();
    return g;
  }
}

function chamfer(w: number, h: number, d: number, c: number): THREE.BufferGeometry {
  const X = w / 2, Y = h / 2, Z = d / 2, out: number[] = [], S = [-1, 1];
  const p = (ax: number, x: number, y: number, z: number): number[] => [x * (ax === 0 ? X : X - c), y * (ax === 1 ? Y : Y - c), z * (ax === 2 ? Z : Z - c)];
  const tri = (a: number[], b: number[], k: number[]) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [k[0] - a[0], k[1] - a[1], k[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (n[0] * (a[0] + b[0] + k[0]) + n[1] * (a[1] + b[1] + k[1]) + n[2] * (a[2] + b[2] + k[2]) < 0) out.push(...a, ...k, ...b); else out.push(...a, ...b, ...k);
  };
  const quad = (a: number[], b: number[], k: number[], e: number[]) => { tri(a, b, k); tri(a, k, e); };
  for (const s of S) { quad(p(0, s, -1, -1), p(0, s, 1, -1), p(0, s, 1, 1), p(0, s, -1, 1)); quad(p(1, -1, s, -1), p(1, 1, s, -1), p(1, 1, s, 1), p(1, -1, s, 1)); quad(p(2, -1, -1, s), p(2, 1, -1, s), p(2, 1, 1, s), p(2, -1, 1, s)); }
  for (const a of S) for (const b of S) { quad(p(0, a, b, -1), p(0, a, b, 1), p(1, a, b, 1), p(1, a, b, -1)); quad(p(0, a, -1, b), p(0, a, 1, b), p(2, a, 1, b), p(2, a, -1, b)); quad(p(1, -1, a, b), p(1, 1, a, b), p(2, 1, a, b), p(2, -1, a, b)); }
  for (const a of S) for (const b of S) for (const e of S) tri(p(0, a, b, e), p(1, a, b, e), p(2, a, b, e));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

/** Shared clock for everything that blinks. */
export const CLOCK = { value: 0 };
/** The ship in view space, and how wide a window to cut (0: none) in anything solid that comes between it and the lens. */
export const CUT = { value: new THREE.Vector4(0, 0, -1, 0) };

/** The one surface: panels, rivets, rust and lit windows, in the model's own space so it never swims. */
export function hullMaterial(o: { scale?: number; rust?: number; windows?: number; metal?: number; rough?: number; light?: number } = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: o.metal ?? 0.45, roughness: o.rough ?? 0.6 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = CLOCK; s.uniforms.uCut = CUT;
    s.uniforms.uS = { value: new THREE.Vector4(o.scale ?? 1, o.rust ?? 0.5, o.windows ?? 0, o.light ?? 1) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 glow;varying vec2 vG;varying vec3 vP;varying vec3 vO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=glow;vP=position;vO=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform float uT;uniform vec4 uS;uniform vec4 uCut;varying vec2 vG;varying vec3 vP;varying vec3 vO;${SHADER.noise}
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float gSeam,gTint,gRust,gWin,gDet;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if(uCut.w>0.){vec3 vp=-vViewPosition;float L=length(uCut.xyz);vec3 sd=uCut.xyz/L;float along=dot(vp,sd);if(along<L-1.6){float off=length(vp-sd*along)*L/max(along,.2);float keep=smoothstep(uCut.w*.72,uCut.w*1.25,off);if(keep<fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))+.001)discard;}}
{ vec3 an=abs(vO);vec2 q=an.x>an.y&&an.x>an.z?vP.zy:an.y>an.z?vP.zx:vP.xy;q*=uS.x;
float px=max(fwidth(q.x),fwidth(q.y));gDet=1.-smoothstep(.12,.55,px);
float row=floor(q.y*1.7);float off=h2(vec2(row,3.));vec2 cell=vec2(floor(q.x*.8+off*3.),row);vec2 f=vec2(fract(q.x*.8+off*3.),fract(q.y*1.7));
vec2 e=min(f,1.-f)/vec2(.8,1.7);float dE=min(e.x,e.y);gSeam=(1.-smoothstep(.012,.03+px,dE))*gDet;
float rim=(1.-smoothstep(.03,.09+px,dE))*gDet;gTint=h2(cell);
vec2 rv=abs(fract(q*5.)-.5);float riv=(1.-smoothstep(.12,.2+px*3.,length(rv)))*step(dE,.11)*step(.05,dE)*(1.-smoothstep(.03,.1,px));
gRust=smoothstep(.5,.78,fbm(vP*uS.x*1.3+7.)+gTint*.12+rim*.08)*uS.y;
float streak=vnoise(vec3(q.x*6.,q.y*.7,3.));
diffuseColor.rgb*=mix(1.,mix(.66,1.16,gTint),max(gDet,.35));
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.23,.085,.035)*(.6+streak),gRust*.8);
diffuseColor.rgb*=1.-gSeam*.72;diffuseColor.rgb+=riv*.05+rim*(1.-gSeam)*.018;
diffuseColor.rgb*=.82+.3*streak;
gWin=0.;if(uS.z>0.){vec2 wq=q*vec2(5.2,7.);vec2 wc=floor(wq);vec2 wf=fract(wq);float on=step(1.-uS.z,h2(wc+11.))*step(.74,h2(cell+5.));
gWin=on*step(.22,wf.x)*step(wf.x,.78)*step(.3,wf.y)*step(wf.y,.68)*(.4+.6*step(.12,fract(h2(wc)*7.+uT*.11*h2(wc+2.))));} }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor*mix(.62,1.25,gTint)+gRust*.35+gSeam*.2,.12,1.);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor*=1.-gRust*.8;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float bl=vG.y>0.?.12+.88*pow(max(0.,sin(uT*3.1+vG.y*6.283)),12.):1.;
totalEmissiveRadiance+=vColor.rgb*vG.x*bl*uS.w+vec3(1.,.72,.38)*gWin*.55*uS.w;`);
  };
  // One program for every hull; what differs between them is only the uniform set above.
  m.customProgramCacheKey = () => 'hull';
  return m;
}

const rnd = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// ------------------------------------------------------------------ the wreckage: one-cell modules

/** Scaffold: an open lattice, thin and rusted. The opposite of a bulwark in every way. */
export function girderGeo(k: number): THREE.BufferGeometry {
  const b = new Build(), t = 0.085, q = 0.46;
  for (const x of [-q, q]) for (const y of [-q, q]) b.bar([x, y, -0.5], [x, y, 0.5], t, INK.girder);
  for (const z of [-q, q]) { b.bar([-q, q, z], [q, q, z], t, INK.ochre); for (const x of [-q, q]) b.bar([x, -q, z], [x, q, z], t, INK.girder); }
  if (k) { b.bar([-q, q, -q], [q, q, q], t * 0.7, INK.primer); b.bar([-q, -q, q], [-q, q, -q], t * 0.7, INK.primer); b.bar([q, -q, -q], [q, q, q], t * 0.7, INK.primer); }
  else { b.bar([q, q, -q], [-q, q, q], t * 0.7, INK.primer); b.bar([-q, q, -q], [0, q, q], t * 0.6, INK.primer); b.bar([q, -q, q], [q, q, -q], t * 0.7, INK.primer); b.box(0.42, 0.05, 0.9, -0.1, 0.3, 0, INK.rust, { c: 0 }); }
  for (const x of [-q, q]) b.box(0.17, 0.17, 0.17, x, q, k ? q : -q, INK.ochre, { c: 0.03 });
  return b.done();
}
export function plateGeo(k: number): THREE.BufferGeometry {
  const b = new Build();
  b.box(0.98, 0.94, 0.98, 0, 0, 0, INK.steel, { c: 0.1 });
  if (k === 0) { b.box(0.6, 0.12, 0.66, 0.06, 0.5, -0.05, INK.pale); b.box(0.1, 0.16, 0.8, -0.36, 0.5, 0, INK.dark); b.box(0.5, 0.5, 0.08, 0, 0, 0.51, INK.gun); }
  else if (k === 1) { for (const x of [-0.27, 0, 0.27]) b.tube(0.075, 0.075, 0.92, x, 0.5, 0, INK.gun, { n: 6 }); b.box(0.8, 0.14, 0.12, 0, 0.5, 0.2, INK.dark); b.box(0.3, 0.3, 0.1, 0.2, 0.05, 0.5, INK.primer); }
  else { b.box(0.44, 0.1, 0.44, -0.18, 0.5, -0.18, INK.gun); b.tube(0.19, 0.19, 0.1, -0.18, 0.56, -0.18, INK.black, { n: 10, r: [Math.PI / 2, 0, 0] }); b.box(0.2, 0.3, 0.2, 0.3, 0.58, 0.28, INK.dark); b.bar([0.3, 0.7, 0.28], [0.3, 1.15, 0.28], 0.035, INK.pale); }
  return b.done();
}
export function windowGeo(): THREE.BufferGeometry {
  const b = new Build();
  b.box(0.98, 0.94, 0.98, 0, 0, 0, INK.dark, { c: 0.08 });
  for (const x of [-0.24, 0.24]) { b.box(0.36, 0.05, 0.7, x, 0.47, 0, INK.warm, { glow: 0.9, c: 0 }); b.box(0.34, 0.5, 0.04, x, 0.02, 0.49, INK.warm, { glow: 0.7, c: 0 }); }
  b.box(0.98, 0.1, 0.09, 0, 0.5, 0, INK.pale); b.box(0.09, 0.12, 0.98, 0, 0.5, 0, INK.pale); b.box(0.98, 0.09, 0.1, 0, 0.02, 0.5, INK.pale);
  return b.done();
}
export function crateGeo(): THREE.BufferGeometry {
  const b = new Build(); // Colour comes from the instance: containers are the one bright thing on a wreck.
  b.box(0.9, 0.84, 0.94, 0, 0, 0, 0xffffff, { c: 0.04 });
  for (let k = -3; k <= 3; k++) { b.box(0.96, 0.07, 0.06, 0, 0.43, k * 0.13, 0xdddddd, { c: 0 }); b.box(0.06, 0.8, 0.06, k * 0.13, 0, 0.48, 0xdddddd, { c: 0 }); }
  for (const x of [-0.45, 0.45]) for (const y of [-0.42, 0.42]) for (const z of [-0.47, 0.47]) b.box(0.13, 0.13, 0.13, x, y, z, 0x555555, { c: 0.02 });
  return b.done();
}
export function tankGeo(): THREE.BufferGeometry {
  const b = new Build();
  b.tube(0.4, 0.4, 0.74, 0, 0, 0, INK.orange, { n: 14 }); b.tube(0.4, 0.24, 0.14, 0, 0, -0.43, INK.pale, { n: 14 }); b.tube(0.24, 0.4, 0.14, 0, 0, 0.43, INK.pale, { n: 14 });
  for (const z of [-0.22, 0.22]) b.ring(0.41, 0.035, 0, 0, z, 0xff6a1f, { n: 16, glow: 2.2 });
  b.box(0.12, 0.92, 0.12, 0.42, 0, 0.2, INK.dark); b.box(0.12, 0.92, 0.12, -0.42, 0, 0.2, INK.dark); b.box(0.9, 0.1, 0.16, 0, -0.42, 0.2, INK.dark);
  b.bar([0.1, 0.42, -0.4], [0.1, 0.42, 0.4], 0.07, INK.hazard);
  return b.done();
}

/** What a bulwark breaks into once it falls: one armoured block, still wearing its stripe. */
export function blockGeo(): THREE.BufferGeometry {
  const b = new Build();
  b.box(1.0, 1.0, 1.0, 0, 0, 0, INK.gun, { c: 0.16 }); b.box(0.7, 0.16, 0.7, 0, 0.5, 0, INK.dark);
  for (const x of [-0.28, 0, 0.28]) b.box(0.13, 0.18, 0.72, x, 0.51, 0, INK.hazard, { r: [0, 0.5, 0], c: 0 });
  return b.done();
}
/** The bulk under a wreck's skin: cheap, dark, mostly hidden. */
export function fillGeo(): THREE.BufferGeometry { return new Build().box(0.97, 0.98, 0.97, 0, 0, 0, INK.gun, { c: 0.06 }).box(1.0, 0.16, 1.0, 0, 0.1, 0, INK.dark, { c: 0 }).done(); }
/** A torn piece of somebody's hull, hanging just outside the lanes: somewhere for a moth to sleep. */
export function roostGeo(): THREE.BufferGeometry {
  const b = new Build(), r = rnd(77);
  b.box(4.4, 0.7, 5.2, 0, -0.4, 0, INK.steel, { c: 0.2, r: [0.03, 0, 0.05] }); b.box(2.6, 0.4, 3.0, 0.4, 0.05, -0.6, INK.gun, { c: 0.12 }); b.box(0.5, 0.06, 4.2, -1.5, -0.02, 0, INK.hazard, { c: 0, r: [0.03, 0, 0.05] });
  for (let k = 0; k < 7; k++) b.bar([-2.1 + k * 0.7, -0.4, 2.4], [-2.2 + k * 0.7 + r() * 0.5, -0.9 - r(), 3.2 + r() * 1.6], 0.13, INK.rust);
  for (let k = 0; k < 5; k++) b.bar([-1.8 + k * 0.9, -0.5, -2.4], [-1.7 + k * 0.9, -0.7 - r() * 0.8, -3 - r() * 1.8], 0.15, INK.girder);
  for (const x of [-1.9, 1.9]) b.bar([x, -0.7, -2], [x * 1.3, -2.6, 1.8], 0.2, INK.girder);
  return b.done();
}

// ------------------------------------------------------------------ the bulwark

/** A bulwark is a machine for not moving: slab sides, buttresses, rams and heat sinks. Two lanes wide, three cells deep. */
export function bulwarkGeo(): THREE.BufferGeometry {
  const b = new Build(), Y = INK.hazard, K = INK.black, D = 0x2b3037;
  b.box(1.94, 2.4, 2.7, 0, 0.5, 0, D, { c: 0.2 });
  // Yellow armour, bolted on in two courses with a black channel of heat sinks between them.
  for (const x of [-0.62, 0.62]) { b.box(0.66, 0.5, 1.5, x, 1.72, 0.42, Y, { c: 0.12 }); b.box(0.66, 0.36, 0.86, x, 1.66, -0.84, INK.gun, { c: 0.1 }); b.box(0.36, 0.1, 0.9, x, 2.0, 0.42, D, { c: 0.04 }); b.box(0.1, 0.12, 0.6, x, 2.06, 0.42, INK.pale, { c: 0 }); }
  b.box(0.46, 0.2, 2.3, 0, 1.68, 0, K); for (let k = -5; k <= 5; k++) b.box(0.42, 0.24, 0.07, 0, 1.76, k * 0.2, INK.steel, { c: 0 });
  // The face you see as you climb: a black-and-yellow bumper over the engine, with a brace each side.
  b.box(2.0, 0.42, 0.34, 0, 1.62, 1.3, K, { c: 0.08 }); for (let k = -3; k <= 3; k++) b.box(0.15, 0.4, 0.05, k * 0.28, 1.62, 1.48, Y, { r: [0, 0, 0.55], c: 0 }); for (let k = -3; k <= 3; k++) b.box(0.15, 0.05, 0.3, k * 0.28, 1.84, 1.3, Y, { r: [0, 0.5, 0], c: 0 });
  for (const x of [-0.84, 0.84]) {
    b.box(0.3, 2.0, 0.5, x, 0.5, 1.4, Y, { c: 0.09 }); b.box(0.16, 1.2, 0.08, x, 0.5, 1.67, K, { c: 0.02 });
    b.tube(0.12, 0.12, 1.0, x * 0.98, 0.2, 1.78, INK.steel, { n: 10, r: [Math.PI / 2, 0, 0] }); b.tube(0.08, 0.08, 0.8, x * 0.98, 0.95, 1.78, INK.pale, { n: 8, r: [Math.PI / 2, 0, 0] });
  }
  b.box(1.9, 0.3, 0.4, 0, -0.5, 1.36, Y, { c: 0.08 });
  // Deck where the scaffold is footed: a row of clamps gripping the first course.
  b.box(1.96, 1.3, 0.34, 0, 0.5, -1.4, INK.gun, { c: 0.08 }); for (const x of [-0.7, 0, 0.7]) { b.box(0.3, 0.66, 0.44, x, 1.1, -1.46, Y, { c: 0.06 }); b.tube(0.09, 0.09, 0.12, x, 1.1, -1.72, INK.pale, { n: 8 }); }
  // Bolts the size of your head.
  for (const x of [-0.88, -0.36, 0.36, 0.88]) for (const z of [-0.2, 1.04]) b.tube(0.07, 0.07, 0.08, x, 2.0, z, INK.pale, { n: 6, r: [Math.PI / 2, 0, 0] });
  b.tube(0.1, 0.1, 0.16, 0, 1.94, -1.16, K, { n: 8, r: [Math.PI / 2, 0, 0] }); b.box(0.16, 0.14, 0.16, 0, 2.08, -1.16, INK.amber, { glow: 7, blink: 0.2, c: 0.03 });
  return b.done();
}
/** The armoured shoulder at each end of a run. Built for the left; the right one is mirrored. */
export function shoulderGeo(side: number): THREE.BufferGeometry {
  const b = new Build();
  b.at(0, 0, 0, () => {
    b.box(0.5, 2.1, 2.3, 0.05, 0.55, 0, INK.hazard, { c: 0.2 }); b.box(0.24, 1.3, 1.6, -0.24, 0.55, 0, 0x2b3037, { c: 0.1 }); for (let k = -1; k <= 1; k++) b.box(0.08, 1.0, 0.2, -0.37, 0.55, k * 0.42, INK.hazard, { r: [0.5, 0, 0], c: 0 });
    for (const z of [-0.8, 0.8]) b.tube(0.12, 0.12, 1.5, -0.12, 0.5, z, INK.steel, { n: 8, r: [Math.PI / 2, 0, 0] });
    b.box(0.1, 0.1, 0.4, -0.3, 1.45, 0, INK.red, { glow: 5, blink: 0.7, c: 0 });
  }, [0, 0, 0], [side, 1, 1]);
  return b.done();
}
/** The hover engine under each segment: a turbine drum, a ring of stators, and a throat full of light. */
export function engineGeo(): THREE.BufferGeometry {
  const b = new Build();
  b.tube(0.82, 0.74, 0.5, 0, 0, -0.1, INK.dark, { n: 18 }); b.tube(0.74, 0.86, 0.3, 0, 0, 0.3, INK.steel, { n: 18, open: true });
  b.ring(0.8, 0.09, 0, 0, 0.46, INK.pale, { n: 22 }); b.ring(0.84, 0.07, 0, 0, 0.02, INK.hazard, { n: 22 });
  b.add(new THREE.CircleGeometry(0.72, 18), 0, 0, 0.2, INK.cyan, { glow: 1.15 });
  for (let k = 0; k < 9; k++) b.at(0, 0, 0.3, () => b.box(0.07, 0.56, 0.16, 0, 0.42, 0, INK.black, { r: [0, 0.5, 0], c: 0 }), [0, 0, (k / 9) * Math.PI * 2]);
  b.tube(0.2, 0.1, 0.3, 0, 0, 0.36, INK.pale, { n: 10 });
  for (let k = 0; k < 4; k++) b.at(0, 0, 0, () => b.box(0.3, 0.26, 0.56, 0, 0.84, -0.05, INK.gun, { c: 0.05 }), [0, 0, Math.PI / 4 + (k * Math.PI) / 2]);
  return b.done();
}

// ------------------------------------------------------------------ the ship

/**
 * The Maw, in the round. The bones are SpaceJourney's vessel (a leaf hull held in a ring, two swept tails); the teeth,
 * the wings and the reactor are Scrapjaw's. Nose toward -z.
 */
export function shipGeo(): THREE.BufferGeometry {
  const b = new Build(), leaf = new THREE.Shape();
  leaf.moveTo(0, 1.15); leaf.quadraticCurveTo(0.4, 0.35, 0.2, -0.85); leaf.lineTo(-0.2, -0.85); leaf.quadraticCurveTo(-0.4, 0.35, 0, 1.15);
  b.add(new THREE.ExtrudeGeometry(leaf, { depth: 0.16, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.08, bevelSegments: 2, curveSegments: 6 }), 0, -0.1, 0, 0xaeb8c2, { r: [-Math.PI / 2, 0, 0] });
  b.ring(0.36, 0.065, 0, 0.16, 0.08, 0xd6dee4, { n: 24, r: [Math.PI / 2, 0, 0] });
  b.add(new THREE.SphereGeometry(0.21, 14, 10), 0, 0.16, 0.08, INK.cyan, { glow: 2.6 });
  for (const s of [-1, 1]) {
    // Jaws: two hooked prongs, toothed on the inside.
    b.bar([s * 0.24, 0.02, -0.55], [s * 0.46, 0.0, -1.05], 0.15, 0x8f9ba8); b.bar([s * 0.46, 0, -1.02], [s * 0.3, -0.01, -1.5], 0.115, 0xd6dee4);
    for (let k = 0; k < 3; k++) b.add(new THREE.ConeGeometry(0.045, 0.16, 5), s * (0.36 - k * 0.012), 0, -1.08 - k * 0.13, INK.bone, { r: [0, 0, s * Math.PI / 2] });
    // Swept wing in two courses, with a hot leading edge.
    const w = new THREE.Shape(); w.moveTo(0.18, 0.35); w.lineTo(0.98, -0.42); w.lineTo(1.12, -0.92); w.lineTo(0.72, -0.72); w.lineTo(0.2, -0.62); w.closePath();
    const wing = new THREE.ExtrudeGeometry(w, { depth: 0.07, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 });
    b.at(0, 0, 0, () => b.add(wing, 0, -0.08, 0, 0x5f6e80, { r: [-Math.PI / 2, 0, 0] }), [0, 0, 0], [s, 1, 1]);
    b.bar([s * 0.26, 0.02, -0.24], [s * 0.95, 0.02, 0.42], 0.055, 0xd6dee4);
    b.box(0.05, 0.05, 0.12, s * 1.09, 0.02, 0.86, s < 0 ? INK.red : INK.green, { glow: 6, c: 0 });
    // Tails and their burners.
    b.add(new THREE.CapsuleGeometry(0.105, 0.72, 4, 8), s * 0.42, 0.1, 0.62, 0x9aa6b3, { r: [Math.PI / 2, 0, 0] }); b.tube(0.1, 0.13, 0.2, s * 0.42, 0.1, 1.1, 0x2a313a, { n: 10, open: true });
    b.add(new THREE.CircleGeometry(0.1, 10), s * 0.42, 0.1, 1.13, INK.amber, { glow: 6 });
    b.box(0.05, 0.36, 0.42, s * 0.44, 0.34, 0.72, INK.hazard, { r: [-0.35, 0, s * -0.2], c: 0.02 });
    // The searchlight pods.
    b.tube(0.1, 0.08, 0.2, s * 0.62, -0.14, -0.1, 0x2a313a, { n: 10 }); b.add(new THREE.SphereGeometry(0.075, 8, 6), s * 0.62, -0.14, -0.2, 0xfff2d8, { glow: 7 });
  }
  b.box(0.2, 0.16, 0.5, 0, 0.12, -0.42, 0x46525f, { c: 0.05 }); b.box(0.13, 0.03, 0.3, 0, 0.21, -0.45, INK.cyan, { glow: 1.6, c: 0 });
  b.tube(0.13, 0.17, 0.3, 0, 0.02, 0.92, 0x2a313a, { n: 12, open: true }); b.add(new THREE.CircleGeometry(0.13, 12), 0, 0.02, 0.98, INK.amber, { glow: 6 });
  return b.done();
}

/** What each graft looks like bolted on (and spinning in its pickup). */
export function graftGeo(id: string): THREE.BufferGeometry {
  const b = new Build();
  if (id === 'vulcan') { b.box(0.24, 0.24, 0.5, 0, 0, 0.1, INK.steel); for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.283; b.tube(0.035, 0.035, 0.6, Math.cos(a) * 0.08, Math.sin(a) * 0.08, -0.4, INK.dark, { n: 6 }); } b.ring(0.12, 0.03, 0, 0, -0.6, INK.cyan, { n: 12, glow: 2 }); }
  else if (id === 'saw') { b.box(0.14, 0.1, 0.4, 0, 0, 0, INK.gun); b.at(0, 0.02, -0.1, () => { b.tube(0.36, 0.36, 0.05, 0, 0, 0, INK.pale, { n: 18, r: [Math.PI / 2, 0, 0] }); for (let k = 0; k < 12; k++) b.at(0, 0, 0, () => b.add(new THREE.ConeGeometry(0.06, 0.16, 4), 0, 0, -0.42, INK.pale, { r: [-Math.PI / 2, 0, 0.5] }), [0, (k / 12) * 6.283, 0]); b.ring(0.2, 0.025, 0, 0.04, 0, INK.red, { n: 14, r: [Math.PI / 2, 0, 0], glow: 2.4 }); }); }
  else if (id === 'scatter') { b.box(0.42, 0.26, 0.36, 0, 0, 0.12, INK.gun); for (const x of [-0.15, 0, 0.15]) b.tube(0.075, 0.1, 0.34, x, 0, -0.18, INK.dark, { n: 8, open: true, r: [0, -x * 1.4, 0] }); b.box(0.44, 0.05, 0.08, 0, 0.14, 0.05, INK.amber, { glow: 2, c: 0 }); }
  else if (id === 'rail') { for (const x of [-0.08, 0.08]) b.box(0.05, 0.16, 1.1, x, 0, -0.3, INK.pale); b.box(0.05, 0.05, 1.0, 0, 0, -0.3, 0xb18cff, { glow: 3.2, c: 0 }); b.box(0.3, 0.24, 0.3, 0, 0, 0.2, INK.dark); }
  else if (id === 'ram') { b.add(new THREE.ConeGeometry(0.34, 0.6, 4), 0, 0, -0.32, INK.pale, { r: [-Math.PI / 2, Math.PI / 4, 0] }); b.box(0.5, 0.36, 0.18, 0, 0, 0.05, INK.hazard); b.box(0.36, 0.3, 0.2, 0, 0, 0.2, INK.dark); }
  else if (id === 'mortar') { b.box(0.34, 0.2, 0.42, 0, 0, 0.05, INK.primer); for (const x of [-0.08, 0.08]) for (const z of [-0.08, 0.14]) { b.tube(0.075, 0.075, 0.3, x, 0.18, z, INK.dark, { n: 8, r: [0.9, 0, 0], open: true }); b.add(new THREE.SphereGeometry(0.055, 6, 5), x, 0.24, z - 0.06, INK.amber, { glow: 2.2 }); } }
  else if (id === 'coil') { b.box(0.16, 0.16, 0.5, 0, 0, 0, INK.dark); for (const z of [-0.18, 0, 0.18]) b.ring(0.17, 0.045, 0, 0, z, z ? INK.ochre : INK.green, { n: 14, glow: z ? 0 : 2.6 }); }
  else { for (const k of [-1, 0, 1]) b.box(0.42, 0.3 - Math.abs(k) * 0.05, 0.1, k * 0.34, 0.02, Math.abs(k) * -0.12, k ? INK.gun : INK.steel, { r: [0, k * -0.5, 0], c: 0.04 }); b.box(0.3, 0.06, 0.12, 0, 0.16, 0, INK.hazard); }
  return b.done();
}

// ------------------------------------------------------------------ moths

/** Drone body: a plated thorax, a segmented abdomen, two masts like antennae. The eyes are lit separately. */
export function mothBodyGeo(luna: boolean): THREE.BufferGeometry {
  const b = new Build(), c = luna ? 0x9fc9b4 : 0x6a5f57, d = luna ? 0x4d7466 : 0x3a332f;
  b.add(new THREE.IcosahedronGeometry(0.27, 1), 0, 0, 0.08, c);
  for (let k = 0; k < 4; k++) b.tube(0.2 - k * 0.035, 0.22 - k * 0.035, 0.16, 0, -0.02, -0.18 - k * 0.15, k % 2 ? d : c, { n: 9 });
  b.add(new THREE.IcosahedronGeometry(0.16, 0), 0, 0.02, 0.36, d);
  for (const s of [-1, 1]) { b.bar([s * 0.06, 0.08, 0.42], [s * 0.26, 0.24, 0.78], 0.025, c); for (let k = 1; k < 4; k++) b.bar([s * (0.06 + k * 0.05), 0.08 + k * 0.04, 0.42 + k * 0.09], [s * (0.16 + k * 0.05), 0.1 + k * 0.04, 0.46 + k * 0.09], 0.014, c); b.box(0.05, 0.22, 0.05, s * 0.14, -0.22, 0.14, d, { r: [0.4, 0, s * 0.5] }); }
  b.tube(0.05, 0.05, 0.3, 0, -0.16, 0.36, INK.black, { n: 6 });
  return b.done();
}
/** One side's pair of wings, hinged at the origin and reaching out along +x (mirrored for the left). */
export function mothWingGeo(side: number, luna: boolean): THREE.BufferGeometry {
  const b = new Build(), c = luna ? 0x7fbfa0 : 0x7d6a58, d = luna ? 0xd8f5dd : 0xb08a5c;
  const slab = (pts: [number, number][], color: number, y: number) => {
    const s = new THREE.Shape(); pts.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z))); s.closePath();
    b.add(new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }), 0, y, 0, color, { r: [-Math.PI / 2, 0, 0] });
  };
  b.at(0, 0, 0, () => {
    slab([[0.05, 0.05], [0.7, 0.42], [1.3, 0.38], [1.42, 0.12], [1.05, -0.22], [0.3, -0.2]], c, 0.02); slab([[0.62, 0.3], [1.16, 0.3], [1.0, 0.02], [0.6, -0.02]], d, 0.05);
    slab(luna ? [[0.05, -0.05], [0.7, -0.2], [0.9, -0.6], [0.66, -1.5], [0.52, -0.75], [0.15, -0.5]] : [[0.05, -0.05], [0.82, -0.16], [0.98, -0.52], [0.7, -0.84], [0.2, -0.5]], c, -0.02);
    b.bar([0, 0.04, 0.05], [1.34, 0.06, 0.34], 0.045, INK.dark); b.bar([0, 0.04, 0], [1.0, 0.05, -0.18], 0.03, INK.dark); b.bar([0, 0, -0.05], [0.76, 0.02, -0.7], 0.03, INK.dark);
    b.add(new THREE.CircleGeometry(0.13, 12), 0.84, 0.085, 0.14, luna ? 0xffe28a : 0x1b1613, { r: [-Math.PI / 2, 0, 0], glow: luna ? 0.8 : 0 });
  }, [0, 0, 0], [side, 1, 1]);
  return b.done();
}
/** The Queen's own body: a lantern slung between two hull plates. Wings are the moths', grown. */
export function queenGeo(): THREE.BufferGeometry {
  const b = new Build();
  b.add(new THREE.IcosahedronGeometry(1.15, 1), 0, 0, 0, 0x4a3f3a);
  for (let k = 0; k < 6; k++) { b.tube(1.0 - k * 0.12, 1.08 - k * 0.12, 0.5, 0, 0, -1.0 - k * 0.52, k % 2 ? 0x2c2624 : 0x6d5a4c, { n: 12 }); b.ring(1.0 - k * 0.12, 0.05, 0, 0, -0.8 - k * 0.52, INK.magenta, { n: 18, glow: 1.8 }); }
  for (const s of [-1, 1]) {
    b.box(0.5, 1.1, 2.0, s * 1.05, 0.35, 0.1, INK.gun, { r: [0, 0, s * -0.4], c: 0.14 }); b.box(0.3, 0.2, 1.7, s * 1.2, 0.95, 0.1, INK.hazard, { r: [0, 0, s * -0.4] });
    b.bar([s * 0.3, 0.6, 0.9], [s * 1.0, 1.5, 2.3], 0.09, 0xb08a5c); for (let k = 1; k < 6; k++) b.bar([s * (0.3 + k * 0.12), 0.6 + k * 0.15, 0.9 + k * 0.23], [s * (0.75 + k * 0.12), 0.65 + k * 0.15, 1.0 + k * 0.23], 0.04, 0xb08a5c);
    for (const z of [0.7, 0, -0.7]) b.bar([s * 0.8, -0.6, z], [s * 1.7, -1.5, z + 0.5], 0.12, 0x2c2624);
    b.add(new THREE.IcosahedronGeometry(0.3, 1), s * 0.42, 0.42, 1.0, INK.magenta, { glow: 3.4 });
  }
  for (let k = -2; k <= 2; k++) b.add(new THREE.ConeGeometry(0.13, 0.9 - Math.abs(k) * 0.15, 5), k * 0.3, 1.25 - Math.abs(k) * 0.1, 0.1, INK.bone, { r: [-0.3, 0, -k * 0.2] });
  return b.done();
}

// ------------------------------------------------------------------ the graveyard

/**
 * Dead ships. Each is modelled lying along z with its flank toward the shaft (+y), about 30 to 40 cells long, and torn
 * open somewhere: ribs showing, decks hanging, a few lamps nobody turned off.
 */
export function hulkGeo(k: number): THREE.BufferGeometry {
  const b = new Build(), r = rnd(k * 977 + 5), R = (a: number, c: number) => a + r() * (c - a);
  const greeble = (n: number, w: number, y: number, z0: number, z1: number, col = [INK.gun, INK.dark, INK.steel]) => { for (let i = 0; i < n; i++) b.box(R(0.4, 1.7), R(0.2, 0.7), R(0.5, 2.4), R(-w, w), y + 0.1, R(z0, z1), col[(r() * col.length) | 0]); };
  const ribs = (w: number, h: number, z0: number, n: number, step: number) => { for (let i = 0; i < n; i++) { const z = z0 + i * step, cut = R(0.4, 1); b.bar([-w, -h, z], [-w * 1.05, h * cut, z], 0.24, INK.rust); b.bar([w, -h, z], [w * 1.05, h * (1.3 - cut), z], 0.24, INK.rust); b.bar([-w, -h, z], [w, -h, z], 0.24, INK.rust); if (r() < 0.45) b.bar([-w * 1.05, h * cut, z], [0, h * 1.02, z + R(-0.5, 0.5)], 0.2, INK.girder); } b.bar([-w * 0.8, -h, z0], [-w * 0.8, -h, z0 + n * step], 0.3, INK.girder); b.bar([w * 0.8, -h, z0], [w * 0.8, -h, z0 + n * step], 0.3, INK.girder); };
  const lamps = (n: number, w: number, y: number, z0: number, z1: number) => { for (let i = 0; i < n; i++) b.box(0.16, 0.12, 0.16, R(-w, w), y, R(z0, z1), [INK.red, INK.amber, INK.cyan][(r() * 3) | 0], { glow: 6, blink: 0.05 + r() * 0.9, c: 0 }); };
  if (k === 0) { // bulk freighter, broken amidships
    b.box(8, 5, 13, 0, -2.5, 9, INK.steel, { c: 0.7 }); b.box(5.4, 1.2, 9, 0, 0.4, 9.5, INK.gun, { c: 0.3 }); ribs(3.6, 2.2, -8, 9, 1.3); b.box(7.4, 4.6, 9, 0.6, -3.1, -14, INK.pale, { r: [0.08, 0.1, 0.12], c: 0.7 });
    for (let i = 0; i < 9; i++) b.box(1.5, 1.4, 3, -2.4 + (i % 3) * 2.2, 0.9 + (r() < 0.3 ? 1.2 : 0), -16.5 + ((i / 3) | 0) * 3.2 + R(-0.2, 0.2), [INK.orange, INK.teal, INK.hazard, INK.primer][(r() * 4) | 0], { r: [0, R(-0.15, 0.15), 0], c: 0.06 });
    b.box(4.4, 3.0, 2.6, 0, 1.6, 14, INK.pale, { c: 0.3 }); b.box(3.8, 0.6, 0.2, 0, 2.2, 12.65, INK.warm, { glow: 0.5, c: 0 }); greeble(26, 3.4, 0, 3, 14); lamps(6, 3.6, 0.6, -18, 15);
  } else if (k === 1) { // carrier: a wedge deck with its hangars gutted
    const s = new THREE.Shape(); s.moveTo(0, 19); s.lineTo(5.5, 2); s.lineTo(6.4, -15); s.lineTo(-6.4, -15); s.lineTo(-5.5, 2); s.closePath();
    b.add(new THREE.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: true, bevelSize: 0.4, bevelThickness: 0.5, bevelSegments: 1 }), 0, -3, 0, INK.steel, { r: [-Math.PI / 2, 0, 0] });
    for (const x of [-3.4, 3.4]) for (let i = 0; i < 4; i++) { b.box(2.6, 0.7, 2.2, x, -0.4, -6 + i * 4.6, INK.black, { c: 0.08 }); b.box(2.3, 0.05, 0.12, x, 0.0, -7 + i * 4.6, INK.amber, { glow: 1.8, c: 0 }); }
    b.box(0.35, 0.12, 26, 0, -0.15, 1, INK.hazard, { c: 0 }); b.box(2, 3.2, 4.4, 1.2, 1.2, 9, INK.pale, { c: 0.35 }); b.box(1.6, 1.1, 2.6, 1.2, 3.1, 9.4, INK.gun, { c: 0.2 }); b.bar([1.2, 3.6, 9.4], [1.5, 7, 10.2], 0.13, INK.steel); b.ring(0.9, 0.09, 1.4, 6, 9.9, INK.steel, { n: 14 });
    greeble(34, 4.6, -0.2, -12, 14); lamps(8, 5, 0.1, -14, 14);
  } else if (k === 2) { // ribcage: a hull with its plates stripped, keel and frames bare
    b.tube(0.8, 0.8, 34, 0, -5, 0, INK.girder, { n: 8 }); for (let i = 0; i < 15; i++) { const z = -16 + i * 2.3, q = 5.2 - Math.abs(i - 7) * 0.32, miss = r() < 0.2; b.ring(q, 0.26, 0, -5 + q * 0.62, z, i % 3 ? INK.rust : INK.steel, { n: 15, m: 4, arc: miss ? 3.4 : 4.3, r: [0, 0, Math.PI * 1.5 - (miss ? 1.7 : 2.15)] }); if (r() < 0.55) b.box(R(1.4, 3), 0.18, R(2, 4.4), R(-3, 3), -4.4, z, INK.gun, { r: [R(-0.1, 0.1), 0, R(-0.2, 0.2)] }); }
    b.box(3, 2.4, 7, 0, -4, 13, INK.steel, { c: 0.5 }); for (const x of [-1, 1]) b.tube(1.3, 0.8, 3, x * 1.6, -4, 17.5, INK.dark, { n: 14, open: true }); greeble(14, 1.6, -4.3, -14, 10); lamps(5, 2, -3.4, -14, 14);
  } else if (k === 3) { // engine block: five dead bells
    b.box(9, 5, 9, 0, -3, -1, INK.gun, { c: 0.8 }); b.box(6.6, 1.2, 14, 0, -0.6, -5, INK.steel, { c: 0.3 });
    for (const [x, y] of [[0, -3], [-3.1, -1.6], [3.1, -1.6], [-3.1, -4.6], [3.1, -4.6]]) { b.tube(1.0, 2.0, 4.2, x, y, 5.4, INK.dark, { n: 18, open: true }); b.ring(2.0, 0.16, x, y, 7.5, INK.steel, { n: 22 }); b.ring(1.35, 0.12, x, y, 5.2, INK.primer, { n: 18 }); b.add(new THREE.CircleGeometry(0.95, 14), x, y, 4.2, 0xff4a1c, { glow: 0.5 }); }
    for (let i = 0; i < 9; i++) b.tube(0.22, 0.22, R(6, 12), R(-4, 4), R(0, 0.6), R(-8, -3), [INK.ochre, INK.pale, INK.gun][i % 3], { n: 7 }); ribs(3.2, 1.8, -17, 5, 1.5); greeble(22, 3.6, 0, -11, 3); lamps(6, 3.6, 0.7, -11, 4);
  } else if (k === 4) { // habitat drum: spun once, does not now
    for (let i = 0; i < 4; i++) { b.tube(4.4, 4.4, 4.6, 0, -4.6, -12 + i * 7.6, i % 2 ? INK.pale : INK.steel, { n: 22 }); b.ring(4.5, 0.32, 0, -4.6, -14.2 + i * 7.6, INK.dark, { n: 26 }); if (i < 3) b.tube(1.5, 1.5, 3.4, 0, -4.6, -8.2 + i * 7.6, INK.girder, { n: 10 }); }
    for (let i = 0; i < 10; i++) b.bar([R(-3, 3), -0.5, -12 + i * 2.6], [R(-3, 3), 0.7, -10 + i * 2.6], 0.12, INK.girder); b.box(1.2, 0.3, 20, 2.6, -1, 0, INK.gun, { r: [0, 0, -0.6] }); greeble(20, 2.2, -0.4, -13, 12); lamps(9, 2.2, 0.0, -14, 13);
  } else { // tanker: spheres on a spine
    b.box(1.6, 1.6, 36, 0, -5.4, 0, INK.girder, { c: 0.2 }); for (let i = 0; i < 5; i++) { const z = -14 + i * 6.6; if (i === 3) { ribs(2.4, 1.4, z - 2, 4, 1.2); continue; } b.add(new THREE.IcosahedronGeometry(3.1, 2), 0, -3.5, z, i % 2 ? INK.bone : INK.ochre); b.ring(3.15, 0.16, 0, -3.5, z, INK.dark, { n: 26 }); b.ring(3.15, 0.12, 0, -3.5, z, INK.dark, { n: 26, r: [0, Math.PI / 2, 0] }); }
    for (const x of [-1.8, 1.8]) b.tube(0.28, 0.28, 32, x, -5, 0, INK.pale, { n: 7 }); b.box(4.6, 3.6, 4, 0, -4, 17.4, INK.steel, { c: 0.5 }); b.box(3.6, 0.5, 0.2, 0, -3, 15.3, INK.warm, { glow: 0.6, c: 0 }); greeble(16, 1.4, -4.4, -16, 16); lamps(7, 2, -3.2, -16, 17);
  }
  return b.done();
}
/** A frame of the shaft itself: a broken hoop of old station ring, just outside the lanes. */
export function hoopGeo(k: number, R0: number): THREE.BufferGeometry {
  const b = new Build(), r = rnd(k * 131 + 9), n = 40;
  for (let i = 0; i < n; i++) {
    if (r() < 0.18 + k * 0.08 || (i > 8 && i < 15 + k * 2)) continue;
    b.at(0, 0, 0, () => { b.box(1.5, 0.5, 0.7, 0, -R0, 0, i % 5 ? INK.gun : INK.steel, { c: 0.08 }); if (i % 4 === 0) b.box(0.5, 0.8, 1.2, 0, -R0 - 0.3, 0, INK.primer); if (i % 5 === 2) b.box(0.3, 0.08, 0.12, 0, -R0 + 0.27, 0.2, INK.amber, { glow: 2.6, blink: ((i * 0.37) % 1) * 0.9 + 0.05, c: 0 }); if (r() < 0.3) b.bar([0, -R0, 0], [R(-1, 1), -R0 - 1.6, 1.5 + r()], 0.12, INK.rust); }, [0, 0, (i / n) * Math.PI * 2]);
  }
  function R(a: number, c: number) { return a + r() * (c - a); }
  return b.done();
}
/** The way out: a working ring, clean and lit, at the top of every round. */
export function gateGeo(R0: number): THREE.BufferGeometry {
  const b = new Build(), n = 24;
  b.ring(R0 + 1.2, 0.5, 0, 0, 0, INK.pale, { n: 72, m: 8 }); b.ring(R0 + 0.62, 0.12, 0, 0, 0.1, INK.cyan, { n: 72, glow: 6 });
  for (let i = 0; i < n; i++) b.at(0, 0, 0, () => { b.box(1.5, 1.0, 1.7, 0, -R0 - 1.3, 0, i % 3 ? INK.steel : INK.gun, { c: 0.15 }); b.box(0.5, 0.1, 0.5, 0, -R0 - 0.72, 0.4, 0xffffff, { glow: 5, blink: i / n * 0.9 + 0.05, c: 0 }); if (i % 6 === 0) { b.box(2.6, 2.4, 3, 0, -R0 - 2.6, 0, INK.pale, { c: 0.3 }); b.box(1.8, 0.2, 0.3, 0, -R0 - 1.35, 1.3, INK.warm, { glow: 2, c: 0 }); b.box(0.3, 5, 0.4, 0, -R0 - 5.6, 0, INK.gun); } }, [0, 0, (i / n) * Math.PI * 2]);
  return b.done();
}
