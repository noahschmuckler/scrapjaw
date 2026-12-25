/** Shaders and small particle systems: the shield, the lane grid, planet, sky, flames, beams, glows, sparks, debris. */
import * as THREE from 'three';
import { N, R } from '../sim';
import { Build, CLOCK, INK, SHADER, hullMaterial } from './geo';

const ADD = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } as const;

// ------------------------------------------------------------------ the shell

/** A piece of thick sphere: latitude x0..x1 measured along the axle, and half-width w in angle round it. */
function shellPiece(x0: number, x1: number, w: number, r0: number, r1: number): THREE.BufferGeometry {
  const out: number[] = [], nx = 3, nw = 4, P = (i: number, k: number, r: number) => { const x = x0 + ((x1 - x0) * i) / nx, q = Math.sqrt(Math.max(0, 1 - x * x)), a = ((k / nw) * 2 - 1) * w; return [x * r, Math.cos(a) * q * r, Math.sin(a) * q * r]; };
  const quad = (a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < nx; i++) for (let k = 0; k < nw; k++) { quad(P(i, k, r1), P(i, k + 1, r1), P(i + 1, k + 1, r1), P(i + 1, k, r1)); quad(P(i, k, r0), P(i + 1, k, r0), P(i + 1, k + 1, r0), P(i, k + 1, r0)); }
  for (let i = 0; i < nx; i++) { quad(P(i, 0, r0), P(i, 0, r1), P(i + 1, 0, r1), P(i + 1, 0, r0)); quad(P(i, nw, r0), P(i + 1, nw, r0), P(i + 1, nw, r1), P(i, nw, r1)); }
  for (let k = 0; k < nw; k++) { quad(P(0, k, r0), P(0, k + 1, r0), P(0, k + 1, r1), P(0, k, r1)); quad(P(nx, k, r0), P(nx, k, r1), P(nx, k + 1, r1), P(nx, k + 1, r0)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return g;
}
/** One of the six armoured doors at each end of the axle. */
function petalGeo(): THREE.BufferGeometry {
  const b = new Build();
  b.add(shellPiece(0.4, 0.93, 0.47, 0.84, 0.95), 0, 0, 0, INK.pale); b.add(shellPiece(0.46, 0.62, 0.36, 0.95, 0.99), 0, 0, 0, INK.hazard); b.add(shellPiece(0.68, 0.88, 0.3, 0.95, 0.985), 0, 0, 0, INK.gun);
  b.add(shellPiece(0.405, 0.43, 0.42, 0.95, 0.975), 0, 0, 0, 0xffffff, { glow: 0.8 });
  for (const a of [-0.36, 0.36]) { const q = Math.sqrt(1 - 0.65 * 0.65) * 0.97; b.tube(0.03, 0.03, 0.05, 0.65 * 0.97, Math.cos(a) * q, Math.sin(a) * q, INK.black, { n: 6, r: [Math.PI / 2, 0, 0] }); }
  return b.done();
}
/** One link of the grinding track that runs round the middle, with its tooth. */
function linkGeo(): THREE.BufferGeometry {
  const b = new Build();
  b.box(0.74, 0.12, 0.36, 0, 0.87, 0, INK.gun, { c: 0.03 }); for (const s of [-1, 1]) { b.box(0.1, 0.1, 0.3, s * 0.31, 0.93, 0, INK.hazard, { c: 0.02 }); b.box(0.24, 0.13, 0.1, s * 0.13, 0.955, s * 0.0 - 0.02, INK.pale, { r: [0, s * 0.5, 0], c: 0.03 }); }
  b.add(new THREE.ConeGeometry(0.09, 0.16, 4), 0, 1.0, 0.06, INK.pale); b.box(0.66, 0.05, 0.035, 0, 0.9, 0.2, 0xffffff, { glow: 0.55, c: 0 });
  return b.done();
}
/** The bearing at each end of the axle. */
function hubGeo(): THREE.BufferGeometry {
  const b = new Build(), r: [number, number, number] = [0, Math.PI / 2, 0];
  b.tube(0.3, 0.36, 0.16, 0.86, 0, 0, INK.gun, { n: 12, r: [0, -Math.PI / 2, 0] }); b.ring(0.3, 0.035, 0.95, 0, 0, INK.hazard, { n: 18, r }); b.tube(0.13, 0.1, 0.12, 0.98, 0, 0, INK.pale, { n: 6, r: [0, -Math.PI / 2, 0] }); b.ring(0.2, 0.02, 0.955, 0, 0, 0xffffff, { n: 14, r, glow: 2.4 });
  return b.done();
}

/**
 * The Smash. The ship folds away inside a riveted iron ball: a grinding track round the middle, six doors clamping shut
 * at each end of the axle. It slams together in five frames, rolls the way you are going, and springs open the moment it
 * stops protecting you. What you see is exactly what the sim enforces: same radius, same frames.
 */
export class Shield {
  group = new THREE.Group();
  /** 0: put away. 1: shut. The ship is hidden while it is mostly shut. */
  shut = 0;
  private body: THREE.Mesh; private rings: THREE.Mesh[] = []; private ringT = 9; private age = 9; private roll = 0; private rate = 0;
  private petals: THREE.InstancedMesh; private links: THREE.InstancedMesh; private hubs: THREE.InstancedMesh; private o = new THREE.Object3D(); private tint = new THREE.Color(); private to = new THREE.Color();
  private u = { gain: { value: 0 }, c: { value: new THREE.Color() } };
  private A = new THREE.Matrix4(); private B = new THREE.Matrix4(); private X = new THREE.Vector3(); private Z = new THREE.Vector3();
  constructor() {
    const m = hullMaterial({ scale: 2.4, rust: 0.1, metal: 0.5, rough: 0.4, whole: true }), inst = (g: THREE.BufferGeometry, n: number) => { const x = new THREE.InstancedMesh(g, m, n); x.frustumCulled = false; for (let k = 0; k < n; k++) x.setColorAt(k, new THREE.Color(1, 1, 1)); this.group.add(x); return x; };
    this.petals = inst(petalGeo(), 12); this.links = inst(linkGeo(), 14); this.hubs = inst(hubGeo(), 2);
    // A thin skin of light at the exact edge of the protection, and the furnace showing between the plates.
    this.body = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({ ...ADD, uniforms: this.u,
      vertexShader: 'varying vec3 vN,vV;void main(){vec4 m=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-m.xyz);gl_Position=projectionMatrix*m;}',
      fragmentShader: 'uniform float gain;uniform vec3 c;varying vec3 vN,vV;void main(){float f=1.-abs(dot(vN,vV));gl_FragColor=vec4(c*gain*(.004+pow(f,5.)*.7),1.);}' }));
    this.body.renderOrder = 5; this.group.add(this.body);
    for (let k = 0; k < 2; k++) {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72), new THREE.MeshBasicMaterial({ ...ADD, color: k ? 0xffffff : 0x5ef2ff, side: THREE.DoubleSide }));
      r.visible = false; this.rings.push(r); this.group.add(r);
    }
  }
  fire(): void { this.ringT = 0; this.age = 0; }
  /** up: away from the wall. dir: the way it is rolling. ends: frames of Rampage left. */
  update(o: { on: boolean; r: number; power: number; gold: boolean; charge: number; up: THREE.Vector3; dir: THREE.Vector3; dt: number; ends: number; cam: THREE.Quaternion }): void {
    const { on, r, charge, dt } = o; this.age += dt;
    // Shut in five frames; open again in nine.
    this.shut = on ? Math.min(1, this.shut + dt / 0.085) : Math.max(charge > 0 ? 0.3 + charge * 0.12 : 0, this.shut - dt / 0.15);
    const k = this.shut, vis = k > 0.001; this.petals.visible = this.links.visible = this.hubs.visible = vis; this.body.visible = on;
    this.ringT += dt; const inv = this.group.quaternion;
    if (vis) {
      this.Z.copy(o.dir).multiplyScalar(-1); this.X.crossVectors(o.up, this.Z).normalize(); this.A.makeBasis(this.X, o.up, this.Z); inv.setFromRotationMatrix(this.A);
      this.rate += ((on ? 11 : charge * 26) - this.rate) * Math.min(1, dt * 14); this.roll -= this.rate * dt;
      const hot = o.gold ? 0 : on ? o.power : charge, stutter = o.gold && o.ends < 80 && (o.ends >> 3) % 2 === 0;
      this.to.setRGB(o.gold ? 1.7 : 1 + hot * 0.9, o.gold ? 1.18 : 1 + hot * 0.02, o.gold ? 0.42 : 1.05 - hot * 0.6); if (stutter) this.to.multiplyScalar(0.45); this.tint.lerp(this.to, on && this.age < 0.05 ? 1 : 0.3);
      // The slam: a white flash and a little overshoot as the doors meet.
      const flash = on ? 1 + 1.3 * Math.exp(-this.age * 22) : 1, over = on ? 1 + Math.sin(Math.min(1, k) * Math.PI) * 0.16 : 1, sc = r * over * (0.42 + 0.58 * k) * (on ? 0.985 : 1), shake = charge > 0 && !on ? Math.sin(this.age * 90) * 0.05 * charge : 0;
      this.o.scale.setScalar(sc); this.to.copy(this.tint).multiplyScalar(flash);
      for (let i = 0; i < 12; i++) {
        const side = i < 6 ? 0 : Math.PI, open = (1 - k) * (1.9 + (i % 2) * 0.35);
        this.o.rotation.set(0, 0, 0); this.o.rotateY(side); this.o.rotateX(((i % 6) + 0.5) * (Math.PI / 3) + (side ? -1 : 1) * this.roll * 0.12); this.o.position.set(shake, 0, 0); this.o.updateMatrix();
        // Hinged at the hub.
        this.B.makeTranslation(0.88, 0.36, 0); this.A.multiplyMatrices(this.o.matrix, this.B); this.B.makeRotationZ(-open); this.A.multiply(this.B); this.B.makeTranslation(-0.88, -0.36, 0); this.A.multiply(this.B); this.petals.setMatrixAt(i, this.A); this.petals.setColorAt(i, this.to);
      }
      for (let i = 0; i < 14; i++) { const e = Math.min(1, Math.max(0, k * 1.6 - (i % 7) * 0.09)); this.o.rotation.set(this.roll + (i / 14) * Math.PI * 2, 0, 0); this.o.position.set(0, 0, 0); this.o.scale.setScalar(sc * (0.35 + 0.65 * e)); this.o.updateMatrix(); this.links.setMatrixAt(i, this.o.matrix); this.links.setColorAt(i, this.to); }
      for (let i = 0; i < 2; i++) { this.o.rotation.set(0, i * Math.PI, 0); this.o.scale.setScalar(sc); this.o.updateMatrix(); this.hubs.setMatrixAt(i, this.o.matrix); this.hubs.setColorAt(i, this.to); }
      for (const m of [this.petals, this.links, this.hubs]) { m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
      this.u.c.value.setRGB(o.gold ? 1 : 0.2 + hot * 0.8, o.gold ? 0.66 : 0.85 - hot * 0.4, o.gold ? 0.12 : 1 - hot * 0.85); this.u.gain.value = (0.6 + 2 * Math.exp(-this.age * 11)) * (stutter ? 0.3 : 1); this.body.scale.setScalar(r);
    }
    this.rings.forEach((m, i) => {
      const q = (this.ringT - i * 0.05) / 0.34; m.visible = q > 0 && q < 1; if (!m.visible) return; m.quaternion.copy(inv).invert().multiply(o.cam);
      m.scale.setScalar(r * (0.6 + (1 - (1 - q) ** 3) * (i ? 1.9 : 3))); (m.material as THREE.MeshBasicMaterial).opacity = (1 - q) ** 2 * (i ? 0.4 : 0.26);
    });
  }
}

/**
 * What hurts and what pays, told apart by shape as well as colour, and drawn flat over a dark rim so that both read
 * against anything. Shots are round, red and spiked, with a white heart. A loose graft sits in square corners of its own
 * colour; scrap and cells are plain gold and green metal, and do not glow.
 */
export function markMaterial(shot: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: CLOCK },
    vertexShader: 'varying vec2 q;varying vec3 c;void main(){q=position.xy*2.;c=instanceColor;vec4 m=viewMatrix*modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.);m.xy+=position.xy*length(instanceMatrix[0].xyz);m.z+=.35;gl_Position=projectionMatrix*m;}',
    fragmentShader: shot ? `uniform float t;varying vec2 q;varying vec3 c;void main(){float r=length(q),a=atan(q.y,q.x)+t*5.;float sp=.54+.26*pow(abs(cos(a*3.)),9.);if(r>1.)discard;
float body=1.-smoothstep(sp-.04,sp+.02,r),core=1.-smoothstep(.26,.34,r);vec3 o=mix(vec3(.9,.03,.05),vec3(1.,.36,.12),smoothstep(.6,.3,r));o=mix(o,vec3(1.35,1.25,1.05),core);
float dark=(1.-smoothstep(sp+.06,1.,r))*.85;gl_FragColor=vec4(o*body*c.r,max(body,dark)*c.g);}` : `varying vec2 q;varying vec3 c;void main(){vec2 a=abs(q);float e=max(a.x,a.y),n=min(a.x,a.y);if(e>.96)discard;float edge=step(.74,e)*step(.34,n);float rim=step(.62,e)*step(.24,n);if(rim<.5)discard;gl_FragColor=vec4(c*edge,edge>.5?.95:.6);}` });
}

// ------------------------------------------------------------------ lane grid

/** The shaft's wall as the ship's computer sees it: lanes, a lane marker ahead of the nose, and a red lane when something is coming down it. */
export class Lanes {
  mesh: THREE.Mesh; private m: THREE.ShaderMaterial;
  constructor() {
    const g = new THREE.CylinderGeometry(R + 0.62, R + 0.62, 150, 96, 1, true); g.rotateX(Math.PI / 2);
    this.m = new THREE.ShaderMaterial({ ...ADD, side: THREE.BackSide, uniforms: { t: CLOCK, su: { value: 0 }, sv: { value: 0 }, warn: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, shock: { value: new THREE.Vector4(0, 0, 99, 0) }, tint: { value: new THREE.Color(INK.cyan) }, aim: { value: 1 } },
      vertexShader: 'varying vec3 p;void main(){vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
      fragmentShader: `uniform float t,su,sv,aim;uniform vec4 warn[6];uniform vec4 shock;uniform vec3 tint;varying vec3 p;const float N=${N}.;
float du(float a,float b){return mod(a-b+N*1.5,N)-N*.5;}
float ln(float x,float w){float f=fwidth(x);return 1.-smoothstep(w,w+f*1.5,abs(x));}
void main(){float u=atan(p.x,-p.y)/6.28318530718*N;float v=-p.z;float a=v-sv;float d=du(u,su);
float far=exp(-max(a,0.)*.028)*smoothstep(-9.,-2.,a);
float fu=min(fwidth(u),fwidth(mod(u,N)));float x2=u*.5;float lane=1.-smoothstep(0.,fu*.6+.012,abs(fract(x2+.5)-.5));if(fu>1.)lane=0.;
float dash=step(.86,fract(v*.09+t*.9+floor(x2)*.37))*lane;
float near=exp(-d*d*.018);vec3 o=tint*(lane*.055+dash*.3)*far*(.35+near);
float strip=smoothstep(1.05,.85,abs(d))*step(1.,a)*exp(-a*.05);float side=(1.-smoothstep(.03,.07+fu,abs(abs(d)-.95)))*step(1.,a)*exp(-a*.045);
float tick=step(.9,fract(v*.25))*strip;o+=tint*(strip*.05+side*.55+tick*.35)*aim;
for(int i=0;i<6;i++){vec4 w=warn[i];if(w.w<=0.)continue;float q=du(u,w.x);float in_=smoothstep(w.y+.15,w.y-.1,abs(q))*step(v,w.z);float run=pow(fract((v-w.z)*.06+t*2.2),3.);float e=1.-smoothstep(.04,.1+fu,abs(abs(q)-w.y));o+=vec3(1.,.09,.13)*w.w*(in_*(.012+.2*run)+e*.22*step(v,w.z))*smoothstep(-9.,-3.,a);}
float sd=length(vec2(d,v-shock.y))-shock.z;o+=mix(tint,vec3(1.),.5)*shock.w*exp(-sd*sd*2.)*(.22+lane*5.)*step(abs(d),N*.5);
gl_FragColor=vec4(o,1.);}` });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
  }
  update(u: number, v: number, z: number, aim: number, tint: THREE.Color): void { this.mesh.position.z = z; const q = this.m.uniforms; q.su.value = u; q.sv.value = v; q.aim.value = aim; q.tint.value.copy(tint); }
  warn(k: number, u: number, half: number, v: number, a: number): void { this.m.uniforms.warn.value[k].set(u, half, v, a); }
  shock(v: number, r: number, a: number): void { this.m.uniforms.shock.value.set(0, v, r, a); }
}

// ------------------------------------------------------------------ planet and sky

export class Planet {
  group = new THREE.Group(); light = new THREE.Vector3(0.75, 0.35, -0.55).normalize();
  private spin: THREE.Mesh;
  constructor(readonly r: number) {
    const u = { t: CLOCK, sun: { value: this.light } };
    this.spin = new THREE.Mesh(new THREE.SphereGeometry(r, 96, 64), new THREE.ShaderMaterial({ uniforms: u,
      vertexShader: 'varying vec3 p,n,w;void main(){p=normalize(position);n=normalize(mat3(modelMatrix)*normal);vec4 q=modelMatrix*vec4(position,1.);w=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}',
      fragmentShader: `uniform float t;uniform vec3 sun;varying vec3 p,n,w;${SHADER.noise}
void main(){vec3 q=p*3.1;float h=fbm(q+fbm(q*1.7)*.9);float land=smoothstep(.5,.535,h);float d=dot(n,sun);float day=smoothstep(-.12,.28,d);
vec3 sea=mix(vec3(.004,.03,.055),vec3(.012,.13,.17),smoothstep(.3,.5,h));vec3 soil=mix(vec3(.2,.075,.03),vec3(.36,.24,.12),fbm(p*17.));soil=mix(soil,vec3(.5,.47,.42),smoothstep(.72,.85,h));
vec3 c=mix(sea,soil,land);float ice=smoothstep(.8,.92,abs(p.y)+fbm(p*8.)*.12);c=mix(c,vec3(.75,.84,.9),ice);
vec3 V=normalize(cameraPosition-w);float spec=pow(max(0.,dot(reflect(-sun,n),V)),40.)*(1.-land);
float cl=smoothstep(.52,.76,fbm(p*vec3(5.,8.,5.)+vec3(t*.006,0.,0.)+fbm(p*11.)*.8));c=mix(c,vec3(.86,.9,.95),cl*.85);
vec3 o=c*(day*.62+.008)+vec3(1.,.72,.45)*spec*day*.5;
float g=vnoise(p*70.);float net=smoothstep(.62,.95,g)*smoothstep(.45,.62,fbm(p*13.))*land*(1.-cl*.8);o+=vec3(1.,.55,.2)*net*(1.-smoothstep(-.15,.1,d))*1.6;
float rim=pow(1.-max(0.,dot(n,V)),3.2);o+=mix(vec3(1.,.36,.12),vec3(.2,.6,1.),smoothstep(-.05,.35,d))*rim*(.08+day*.55);
gl_FragColor=vec4(o,1.);}` }));
    const air = new THREE.Mesh(new THREE.SphereGeometry(r * 1.045, 80, 48), new THREE.ShaderMaterial({ ...ADD, side: THREE.BackSide, uniforms: u,
      vertexShader: 'varying vec3 n,w;void main(){n=normalize(mat3(modelMatrix)*normal);vec4 q=modelMatrix*vec4(position,1.);w=q.xyz;gl_Position=projectionMatrix*viewMatrix*q;}',
      fragmentShader: 'uniform vec3 sun;varying vec3 n,w;void main(){vec3 V=normalize(cameraPosition-w);float f=max(0.,-dot(n,V));float d=smoothstep(-.35,.4,dot(n,sun));gl_FragColor=vec4(mix(vec3(1.,.32,.1),vec3(.22,.6,1.),d)*pow(min(1.,f*3.4),3.)*(.1+d)*.75,1.);}' }));
    this.group.add(this.spin, air);
  }
  turn(a: number): void { this.spin.rotation.set(0.4, a, 0.2); }
}

export class Sky {
  mesh: THREE.Mesh; m: THREE.ShaderMaterial;
  constructor() {
    this.m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, f: { value: new THREE.Color() }, t: CLOCK },
      vertexShader: 'varying vec3 d;void main(){d=position;vec4 q=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=q.xyww;}',
      fragmentShader: `uniform vec3 a,b,f;uniform float t;varying vec3 d;${SHADER.noise}
void main(){vec3 n=normalize(d);float c=fbm(n*2.6+vec3(3.));float e=fbm(n*5.5+c*2.4);
vec3 o=f*.3+a*pow(smoothstep(.36,.8,c),1.6)*.85+b*pow(smoothstep(.45,.85,e),2.)*.75;
float up=max(0.,-n.z);o+=mix(a,b,.35)*pow(up,14.)*.4; // haze gathers at the top of the shaft, so the hulks stand out against it
vec3 g=n*190.;vec3 i=floor(g);float s=hash1(i);vec3 q=fract(g)-.5;o+=vec3(.8,.9,1.)*step(.9935,s)*smoothstep(.32,.0,length(q))*(.5+3.*fract(s*571.));
gl_FragColor=vec4(o,1.);}` });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = -10;
  }
}

// ------------------------------------------------------------------ flames, beams

/** Exhaust: an additive cone with fire scrolling down it. Colour and strength come from the instance colour. */
export function flameMaterial(beam = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ ...ADD, side: THREE.DoubleSide, uniforms: { t: CLOCK },
    vertexShader: 'varying vec2 k;varying vec3 c;varying vec3 vN,vV;void main(){k=uv;c=vec3(1.);mat4 m=modelMatrix;vec3 nn=normal;\n#ifdef USE_INSTANCING\nm=modelMatrix*instanceMatrix;c=instanceColor;\n#endif\nvec4 q=viewMatrix*m*vec4(position,1.);vN=normalize(mat3(viewMatrix)*mat3(m)*nn);vV=normalize(-q.xyz);gl_Position=projectionMatrix*q;}',
    fragmentShader: beam ? 'varying vec2 k;varying vec3 c;varying vec3 vN,vV;void main(){float y=k.y;gl_FragColor=vec4(c*pow(1.-y,1.5)*smoothstep(0.,.05,y)*pow(abs(dot(vN,vV)),1.6),1.);}' : `uniform float t;varying vec2 k;varying vec3 c;varying vec3 vN,vV;${SHADER.noise}
void main(){float y=k.y;float n=vnoise(vec3(k.x*9.,y*5.-t*13.,t*2.));float a=pow(1.-y,1.7)*(.45+n*.9)*pow(abs(dot(vN,vV)),1.2);gl_FragColor=vec4(mix(c,vec3(1.)*max(c.r,max(c.g,c.b)),pow(1.-y,5.)*.8)*a*2.4,1.);}` });
}
/** Points toward +z, base at the origin, one unit long and one wide. */
export function flameGeo(): THREE.BufferGeometry { const g = new THREE.CylinderGeometry(0.12, 0.5, 1, 14, 1, true); g.translate(0, 0.5, 0); g.rotateX(Math.PI / 2); return g; }

export function beamMesh(): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.CylinderGeometry(1, 0.03, 1, 28, 1, true); g.translate(0, 0.5, 0); g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...ADD, side: THREE.DoubleSide, uniforms: { k: { value: 1 }, t: CLOCK },
    vertexShader: 'varying float y;varying vec3 vN,vV,p;void main(){y=uv.y;vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;vec4 q=viewMatrix*w;vN=normalize(normalMatrix*normal);vV=normalize(-q.xyz);gl_Position=projectionMatrix*q;}',
    fragmentShader: `uniform float k,t;varying float y;varying vec3 vN,vV,p;${SHADER.noise}
void main(){float e=pow(abs(dot(vN,vV)),2.6);float dust=.55+.75*vnoise(p*.9+vec3(0.,0.,t*2.));gl_FragColor=vec4(vec3(1.,.9,.72)*e*dust*k*pow(1.-y,2.2)*.085*smoothstep(0.,.05,y),1.);}` }));
  m.frustumCulled = false; m.renderOrder = 3;
  return m;
}

// ------------------------------------------------------------------ glows, sparks, debris

/** Every soft light in the scene that is not a real light, redrawn from scratch each frame as points. */
export class Glows {
  points: THREE.Points; private n = 0; private p: Float32Array; private c: Float32Array; private m: THREE.ShaderMaterial; private g = new THREE.BufferGeometry();
  constructor(private cap = 3200) {
    this.p = new Float32Array(cap * 4); this.c = new Float32Array(cap * 3);
    this.g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3)); this.g.setAttribute('q', new THREE.BufferAttribute(this.p, 4)); this.g.setAttribute('c', new THREE.BufferAttribute(this.c, 3));
    this.m = new THREE.ShaderMaterial({ ...ADD, uniforms: { k: { value: 500 }, px: { value: 2 }, fog: { value: 0.016 } },
      vertexShader: 'uniform float k,px,fog;attribute vec4 q;attribute vec3 c;varying vec3 vc;void main(){vec4 m=modelViewMatrix*vec4(q.xyz,1.);gl_Position=projectionMatrix*m;float s=q.w*k/max(.1,-m.z);float d=fog*max(0.,-m.z);gl_PointSize=max(px,s);vc=c*exp(-d*d*.55)*min(1.,.35+s/px);}',
      fragmentShader: 'varying vec3 vc;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float a=pow(1.-r,2.2)+smoothstep(.34,.1,r)*.9;gl_FragColor=vec4(vc*a,1.);}' });
    this.points = new THREE.Points(this.g, this.m); this.points.frustumCulled = false; this.points.renderOrder = 4;
  }
  begin(k: number, px: number, fog: number): void { this.n = 0; this.m.uniforms.k.value = k; this.m.uniforms.px.value = px; this.m.uniforms.fog.value = fog; }
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number): void { if (this.n >= this.cap) return; const i = this.n++; this.p[i * 4] = x; this.p[i * 4 + 1] = y; this.p[i * 4 + 2] = z; this.p[i * 4 + 3] = size; this.c[i * 3] = r; this.c[i * 3 + 1] = g; this.c[i * 3 + 2] = b; }
  end(): void { const { q, c } = this.g.attributes as Record<string, THREE.BufferAttribute>; q.clearUpdateRanges(); q.addUpdateRange(0, this.n * 4); c.clearUpdateRanges(); c.addUpdateRange(0, this.n * 3); q.needsUpdate = c.needsUpdate = true; this.g.setDrawRange(0, this.n); }
}

interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; life: number; size: number; r: number; g: number; b: number; drag: number; fall: number }
export class Sparks {
  list: Spark[] = [];
  constructor(private cap = 1100) {}
  emit(x: number, y: number, z: number, n: number, speed: number, life: number, size: number, color: THREE.Color, gain = 1, o: { drag?: number; fall?: number; vz?: number } = {}): void {
    for (let k = 0; k < n; k++) {
      if (this.list.length >= this.cap) this.list.shift();
      const a = Math.random() * 6.283, c = Math.random() * 2 - 1, s = Math.sqrt(1 - c * c), v = speed * (0.25 + Math.random());
      this.list.push({ x, y, z, vx: Math.cos(a) * s * v, vy: Math.sin(a) * s * v, vz: c * v + (o.vz ?? 0), t: 0, life: life * (0.5 + Math.random()), size: size * (0.5 + Math.random()), r: color.r * gain, g: color.g * gain, b: color.b * gain, drag: o.drag ?? 2.2, fall: o.fall ?? 9 });
    }
  }
  step(dt: number, G: Glows): void {
    this.list = this.list.filter((p) => (p.t += dt) < p.life);
    for (const p of this.list) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; p.vz = p.vz * d + p.fall * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const k = 1 - p.t / p.life; G.add(p.x, p.y, p.z, p.size * (0.4 + k * 0.6), p.r * k, p.g * k, p.b * k); }
  }
}

interface Chunk { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; sx: number; sy: number; t: number; life: number; s: number; c: THREE.Color; hot: number }
/** Torn metal. It tumbles, it falls toward the planet, and well below you it starts to burn. */
export class Debris {
  mesh: THREE.InstancedMesh; list: Chunk[] = []; private o = new THREE.Object3D();
  constructor(private cap = 420) {
    const b = new Build(); b.box(1, 0.28, 0.7, 0, 0, 0, 0xffffff, { c: 0.05 }); b.bar([-0.5, 0.1, 0.3], [0.7, 0.35, -0.2], 0.1, 0xcccccc); b.box(0.35, 0.3, 0.3, 0.2, 0.15, 0.1, 0xbbbbbb);
    this.mesh = new THREE.InstancedMesh(b.done(), hullMaterial({ scale: 1.4, rust: 0.7 }), cap); this.mesh.frustumCulled = false; this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  }
  emit(x: number, y: number, z: number, n: number, speed: number, size: number, color: THREE.Color, hot = 0, vz = 0): void {
    for (let k = 0; k < n; k++) {
      if (this.list.length >= this.cap) this.list.shift();
      const v = () => (Math.random() * 2 - 1) * speed;
      this.list.push({ x: x + v() * 0.04, y: y + v() * 0.04, z: z + v() * 0.04, vx: v(), vy: v(), vz: v() + vz, rx: Math.random() * 6, ry: Math.random() * 6, sx: v() * 0.8 + 2, sy: v() * 0.8, t: 0, life: 1.4 + Math.random() * 1.4, s: size * (0.35 + Math.random() * 0.9), c: color.clone().multiplyScalar(0.7 + Math.random() * 0.5), hot });
    }
  }
  step(dt: number, G: Glows, shipZ: number): void {
    this.list = this.list.filter((p) => (p.t += dt) < p.life && p.z < shipZ + 60);
    const c = new THREE.Color();
    this.list.forEach((p, i) => {
      p.vz += 13 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rx += p.sx * dt; p.ry += p.sy * dt;
      const k = Math.min(1, (p.life - p.t) * 3), burn = Math.max(p.hot * Math.exp(-p.t * 2.2), Math.min(1, Math.max(0, (p.z - shipZ - 1) / 7)));
      this.o.position.set(p.x, p.y, p.z); this.o.rotation.set(p.rx, p.ry, 0); this.o.scale.setScalar(p.s * k); this.o.updateMatrix(); this.mesh.setMatrixAt(i, this.o.matrix);
      c.copy(p.c); c.r += burn * 3; c.g += burn * 0.9; c.b += burn * 0.15; this.mesh.setColorAt(i, c);
      if (burn > 0.15) G.add(p.x, p.y, p.z, p.s * 2.4 * k, burn * 1.1, burn * 0.36, burn * 0.07);
    });
    this.mesh.count = this.list.length; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
