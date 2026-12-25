/** The finished picture: bloom, then one pass for tone, the Smash's lens kick, damage and grain. */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export class Post {
  private comp: EffectComposer; pass: RenderPass; private bloom: UnrealBloomPass; private fin: ShaderPass;
  /** kick: lens punch (0..1). dark: how far the world dims behind the shield. hurt: red edges. white: fade to light. */
  kick = 0; dark = 0; hurt = 0; white = 0; centre = new THREE.Vector2(0.5, 0.35);
  constructor(private gl: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera) {
    this.comp = new EffectComposer(gl, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(64, 64), 0.24, 0.4, 1.1);
    this.fin = new ShaderPass(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, kick: { value: 0 }, dark: { value: 0 }, hurt: { value: 0 }, white: { value: 0 }, c: { value: this.centre }, t: { value: 0 }, asp: { value: 1 }, rad: { value: 0.2 } },
      vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `uniform sampler2D tDiffuse;uniform float kick,dark,hurt,white,t,asp,rad;uniform vec2 c;varying vec2 u;
vec3 aces(vec3 x){x*=.95;x=max(vec3(0.),x-.006);return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec2 d=u-c;float r=length(d*vec2(asp,1.));vec3 o;
if(kick>.01){float k=kick*.055*smoothstep(rad*.6,rad*1.8,r);o=vec3(0.);for(int i=0;i<7;i++){float s=1.-k*float(i)*.5;vec2 p=c+d*s;o+=vec3(texture2D(tDiffuse,p+d*k*.22).r,texture2D(tDiffuse,p).g,texture2D(tDiffuse,p-d*k*.22).b);}o/=7.;}
else o=texture2D(tDiffuse,u).rgb;
float out_=smoothstep(rad*.75,rad*2.1,r);o*=1.-dark*.62*out_;float l=dot(o,vec3(.3,.6,.1));o=mix(o,vec3(l)*vec3(.7,.9,1.15),dark*.5*out_);
vec2 q=u-.5;float vig=dot(q,q);o*=1.-vig*.85;o=mix(o,vec3(1.,.04,.08)*(.3+l),hurt*smoothstep(.08,.42,vig)*.9);
o=aces(o);o=mix(o,vec3(.93,.98,1.),white);o=pow(o,vec3(.4545));o+=(fract(sin(dot(u*vec2(931.,1217.)+t,vec2(12.9898,78.233)))*43758.5453)-.5)*.022;gl_FragColor=vec4(o,1.);}`,
      depthTest: false, depthWrite: false,
    }));
    this.pass = new RenderPass(scene, cam); this.comp.addPass(this.pass); this.comp.addPass(this.bloom); this.comp.addPass(this.fin);
  }
  resize(w: number, h: number, ratio: number, bloom: boolean): void { this.comp.setPixelRatio(ratio); this.comp.setSize(w, h); this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2); this.bloom.enabled = bloom; }
  render(time: number, rad: number): void {
    const q = (this.fin.material as THREE.ShaderMaterial).uniforms, s = this.gl.getDrawingBufferSize(new THREE.Vector2());
    q.kick.value = this.kick; q.dark.value = this.dark; q.hurt.value = this.hurt; q.white.value = this.white; q.c.value.copy(this.centre); q.t.value = time % 10; q.asp.value = s.x / s.y; q.rad.value = rad;
    this.comp.render();
  }
}
