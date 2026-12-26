import * as THREE from 'three';
import type { Conditions } from './conditions';
import { createSeededRandom } from './terrainMath';

/** A single camera-near particle field. World-space wrapping keeps flakes stationary as the car moves. */
export function precipitation(parent: THREE.Group) {
  const random = createSeededRandom(8543);
  const geometry = new THREE.BufferGeometry();
  const coords = Float32Array.from({ length: 1500 * 3 }, () => random());
  geometry.setAttribute('position', new THREE.BufferAttribute(coords, 3));
  const uniforms = {
    uCenter: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uSnow: { value: 0 },
    uDust: { value: 0 },
    uNight: { value: 0 },
    uDensity: { value: 0 },
  };
  const particles = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
      uniform vec3 uCenter;
      uniform float uTime, uSnow, uDust;
      varying float vAlpha;
      void main(){
        vec3 span=vec3(62.,28.,62.);
        float phase=position.x*43.;
        vec3 velocity=mix(vec3(1.8,-19.,.5),vec3(.75,-1.9,.24),uSnow);
        velocity=mix(velocity,vec3(5.4,.21,1.),uDust);
        vec3 shift=velocity*uTime*(.85+.35*position.z);
        shift.x+=sin(uTime*1.54+phase)*uSnow*.62;
        vec3 delta=mod(position*span+shift-uCenter+span*.5,span)-span*.5;
        if (uDust>0.) delta.y = (position.y*3.5 - .8) + .44*sin(uTime+phase);
        vec4 cam=modelViewMatrix*vec4(delta+uCenter,1.);
        gl_Position=projectionMatrix*cam;
        float d=length(delta);
        vAlpha=(1.-smoothstep(17.,30.,d))*smoothstep(1.,4.,-cam.z)*smoothstep(-6.,-.5,delta.y);
        float size=mix(mix(123.,51.,uSnow),95.,uDust);
        if (uDust>0.) vAlpha*=smoothstep(4.,13.,-cam.z);
        gl_PointSize=clamp(size/max(1.2,-cam.z),1.4,15.);
      }`,
      fragmentShader: `
      uniform float uSnow, uDust, uNight, uDensity;
      varying float vAlpha;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float drop = (1.-smoothstep(.02,.10,abs(p.x+.14*p.y)))*(1.-smoothstep(.2,.5,abs(p.y)));
        float flake=1.-smoothstep(.2,.49,length(p));
        float shape=mix(drop*.44,flake*.96,uSnow);
        float sand=1.-smoothstep(.03,.49,length(p*vec2(1.,3.8)));
        shape=mix(shape,sand*.25,uDust);
        float alpha=shape*vAlpha*uDensity;
        if (alpha < 0.006) discard;
        vec3 tint=mix(vec3(.82,.92,1.),vec3(.92,.63,.33),uDust);
        gl_FragColor=vec4(tint*(1.-.47*uNight),alpha);
        #include <colorspace_fragment>
      }`,
    }),
  );
  particles.frustumCulled = false;
  particles.name = 'Regional weather';
  parent.add(particles);
  return (elapsed: number, x: number, y: number, z: number, reduced: boolean, c: Conditions) => {
    const strength = Math.max(c.rain, c.snow, c.dust);
    particles.visible = !reduced && strength > 0.01;
    if (!particles.visible) return;
    uniforms.uCenter.value.set(x, y, z);
    uniforms.uTime.value = elapsed;
    uniforms.uSnow.value = Number(c.snow > c.rain && c.snow > c.dust);
    uniforms.uDust.value = Number(c.dust > c.rain && c.dust > c.snow);
    uniforms.uNight.value = Math.max(0, c.light - 1);
    uniforms.uDensity.value = strength;
  };
}
