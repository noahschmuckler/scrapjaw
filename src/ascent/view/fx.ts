/** Shaders and small particle systems: the shield, the lane grid, planet, sky, flames, beams, glows, sparks, debris. */
import * as THREE from 'three';
import { N, R } from '../sim';
import { Build, CLOCK, INK, SHADER, hullMaterial } from './geo';

const ADD = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } as const;

// ------------------------------------------------------------------ shield

/**
 * The Smash shield. A sphere of plates that slams together round the ship in a few frames, burns while it protects you,
 * and flies apart the moment it stops. What you see is exactly what the sim enforces: same radius, same frames.
 */
export class Shield {
  group = new THREE.Group();
  private u = { t: CLOCK, open: { value: 0 }, burst: { value: 0 }, heat: { value: 0 }, power: { value: 0 }, dir: { value: new THREE.Vector3(0, 0, -1) }, charge: { value: 0 } };
  private shell: THREE.Mesh; private body: THREE.Mesh; private rings: THREE.Mesh[] = []; private ringT = 9; private gone = 1; private was = false; private age = 0;
  constructor() {
    const g = new THREE.IcosahedronGeometry(1, 2), n = g.attributes.position.count, bary = new Float32Array(n * 3), mid = new Float32Array(n * 3), rnd = new Float32Array(n), p = g.attributes.position;
    for (let i = 0; i < n; i += 3) {
      const m = new THREE.Vector3(); for (let k = 0; k < 3; k++) m.add(new THREE.Vector3().fromBufferAttribute(p, i + k)); m.divideScalar(3);
      const r = Math.random(); for (let k = 0; k < 3; k++) { bary[(i + k) * 3 + k] = 1; m.toArray(mid, (i + k) * 3); rnd[i + k] = r; }
    }
    g.setAttribute('bary', new THREE.BufferAttribute(bary, 3)); g.setAttribute('mid', new THREE.BufferAttribute(mid, 3)); g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 1));
    this.shell = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...ADD, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: `uniform float open,burst,charge,t;attribute vec3 bary,mid;attribute float rnd;varying vec3 vB,vN,vV,vM;varying float vR,vK;
void main(){vB=bary;vR=rnd;vM=mid;
float k=clamp(open*1.7-rnd*.7,0.,1.);float e=1.-pow(1.-k,3.);float over=1.+sin(k*3.1416)*.38;
vec3 c=mid*(e*over),q=(position-mid)*(e*.985);
float ch=step(rnd,charge)*(1.-step(.001,open));
if(ch>0.){c=mid*(.62+.1*sin(t*30.+rnd*40.)*charge);q=(position-mid)*.55;k=charge*.6;}
c*=1.+burst*(.35+rnd*1.1);float a=burst*(rnd*7.-3.5);q=mix(q,q.yzx,clamp(abs(a)*.3,0.,1.))*(1.-burst*.7);
vK=k;vec4 m=modelViewMatrix*vec4(c+q,1.);vN=normalize(normalMatrix*mid);vV=normalize(-m.xyz);gl_Position=projectionMatrix*m;}`,
      fragmentShader: `uniform float t,open,burst,heat,power,charge;uniform vec3 dir;varying vec3 vB,vN,vV,vM;varying float vR,vK;
void main(){if(vK<=.001)discard;float w=min(vB.x,min(vB.y,vB.z)),f=fwidth(w);float edge=1.-smoothstep(f*.7,f*1.7+.012,w);float halo=1.-smoothstep(0.,.16,w);
float fr=pow(1.-abs(dot(vN,vV)),2.2);float bow=pow(max(0.,dot(vM,dir)),3.);
float band=pow(.5+.5*sin(vM.z*9.+t*26.),6.);float flick=.75+.25*sin(t*50.+vR*60.);
vec3 cold=vec3(.16,.85,1.),hot=vec3(1.,.42,.08),gold=vec3(1.,.74,.16);vec3 c=mix(cold,hot,clamp(power*.75,0.,1.));c=mix(c,gold,heat);
float flash=exp(-max(0.,open-1.)*5.);
float front=gl_FrontFacing?1.:.42;vec3 o=c*front*(edge*(1.1+1.6*fr)*flick+halo*.12+pow(fr,2.)*.8+step(.84,vR)*.13*flick+band*(.02+edge*.6))+mix(c,vec3(1.),.6)*edge*bow*1.6+c*bow*.1+mix(c,vec3(1.),.5)*flash*(.1+edge*1.4);
if(charge>0.&&open<=0.)o=mix(vec3(1.,.5,.12),vec3(1.),step(1.,charge)*.6)*(edge*2.+.25)*(.4+charge);
o*=.62;o*=1.-burst*burst;if(burst>0.)o=mix(o,vec3(.25,.55,1.)*(edge+.2),burst)*(1.-burst);
gl_FragColor=vec4(o,1.);}` }));
    this.body = new THREE.Mesh(new THREE.SphereGeometry(0.97, 32, 20), new THREE.ShaderMaterial({ ...ADD, side: THREE.BackSide, uniforms: this.u,
      vertexShader: 'varying vec3 vN,vV;void main(){vec4 m=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-m.xyz);gl_Position=projectionMatrix*m;}',
      fragmentShader: 'uniform float open,heat,power,burst;varying vec3 vN,vV;void main(){if(open<=0.||burst>0.)discard;float f=1.-abs(dot(vN,vV));vec3 c=mix(mix(vec3(.05,.42,.7),vec3(.8,.22,.03),clamp(power*.75,0.,1.)),vec3(.8,.5,.06),heat);gl_FragColor=vec4(c*(.035+pow(f,4.)*1.1)*min(1.,open*2.),1.);}' }));
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72), new THREE.MeshBasicMaterial({ ...ADD, color: k ? 0xffffff : 0x5ef2ff, side: THREE.DoubleSide }));
      m.visible = false; this.rings.push(m); this.group.add(m);
    }
    this.shell.frustumCulled = this.body.frustumCulled = false; this.shell.renderOrder = 6; this.body.renderOrder = 5;
    this.group.add(this.shell, this.body);
  }
  fire(): void { this.ringT = 0; }
  update(on: boolean, r: number, power: number, gold: boolean, charge: number, dir: THREE.Vector3, dt: number, ends: number): void {
    if (on && !this.was) { this.age = 0; this.gone = 0; if (this.ringT > 0.05) this.ringT = 0; }
    this.was = on; this.age += dt;
    if (!on) this.gone = Math.min(1, this.gone + dt / 0.24);
    const U = this.u;
    // Fully closed in five frames.
    U.open.value = on ? this.age / 0.085 : this.gone < 1 ? 1.5 : 0;
    U.burst.value = on || this.gone >= 1 ? 0 : this.gone; U.power.value = power; U.dir.value.copy(dir);
    U.heat.value += ((gold ? 1 : 0) - U.heat.value) * Math.min(1, dt * 10); U.charge.value = on ? 0 : charge;
    this.shell.visible = on || this.gone < 1 || charge > 0; this.body.visible = on;
    // The last few frames of a Rampage stutter, so its end is never a surprise.
    const blink = gold && ends < 80 && (ends >> 3) % 2 === 0 ? 0.9 : 1;
    this.shell.scale.setScalar((on || this.gone < 1 ? r : 2.1) * blink); this.body.scale.setScalar(r * blink);
    this.ringT += dt;
    this.rings.forEach((m, k) => {
      const q = (this.ringT - k * 0.05) / 0.38; m.visible = q > 0 && q < 1; if (!m.visible) return;
      m.scale.setScalar(r * (0.6 + (1 - (1 - q) ** 3) * (k ? 2.1 : 3.4))); (m.material as THREE.MeshBasicMaterial).opacity = (1 - q) ** 2 * (k ? 0.5 : 0.35);
    });
  }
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
float vv=v*.125;float ring=1.-smoothstep(0.,fwidth(vv)*1.2+.004,abs(fract(vv+.5)-.5));
float dash=step(.86,fract(v*.09+t*.9+floor(x2)*.37))*lane;
float near=exp(-d*d*.018);vec3 o=tint*(lane*.055+ring*.07+dash*.3)*far*(.35+near);
float strip=smoothstep(1.05,.85,abs(d))*step(1.,a)*exp(-a*.05);float side=(1.-smoothstep(.03,.07+fu,abs(abs(d)-.95)))*step(1.,a)*exp(-a*.045);
float tick=step(.9,fract(v*.25))*strip;o+=tint*(strip*.05+side*.55+tick*.35)*aim;
for(int i=0;i<6;i++){vec4 w=warn[i];if(w.w<=0.)continue;float q=du(u,w.x);float in_=smoothstep(w.y+.15,w.y-.1,abs(q))*step(v,w.z);float run=pow(fract((v-w.z)*.06+t*2.2),3.);float e=1.-smoothstep(.04,.1+fu,abs(abs(q)-w.y));o+=vec3(1.,.09,.13)*w.w*(in_*(.03+.34*run)+e*.55*step(v,w.z))*smoothstep(-9.,-3.,a);}
float sd=length(vec2(d,v-shock.y))-shock.z;o+=mix(tint,vec3(1.),.5)*shock.w*exp(-sd*sd*2.)*(.22+lane*5.+ring*5.)*step(abs(d),N*.5);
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
