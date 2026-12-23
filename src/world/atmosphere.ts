import * as THREE from 'three';
import type { Conditions } from './conditions';

const moon = new THREE.Vector3(-0.23, 0.27, 1).normalize();
const nightHaze = new THREE.Color('#36486c');
const rainHaze = new THREE.Color('#a1b6c4');
const snowHaze = new THREE.Color('#dae8f2');
const dustyHaze = new THREE.Color('#ffd09a');
const midday = new THREE.Vector3(48, 68, 34).normalize();
const sunset = new THREE.Vector3(-0.1, 0.103, 1).normalize();
const dayHaze = new THREE.Color('#c4e8f6');
const lateHaze = new THREE.Color('#ffc697');

export function createAtmosphere() {
  // All materials share these uniforms so the bright path on the water follows the sun.
  return {
    uSun: { value: midday.clone() },
    uEvening: { value: 0 },
    uNight: { value: 0 },
    uCloud: { value: 0 },
    uHaze: { value: dayHaze.clone() },
  };
}

export type Atmosphere = ReturnType<typeof createAtmosphere>;

export function setSunAngle(sky: Atmosphere, c: Conditions): void {
  const amount = Math.min(1, c.light);
  const night = Math.max(0, c.light - 1);
  sky.uNight.value = night;
  sky.uCloud.value = c.rain * 0.8 + c.snow * 0.34;
  sky.uEvening.value = amount;
  sky.uSun.value.lerpVectors(midday, sunset, amount).lerp(moon, night).normalize();
  sky.uHaze.value
    .lerpColors(dayHaze, lateHaze, amount)
    .lerp(rainHaze, c.rain * 0.83)
    .lerp(snowHaze, c.snow * 0.6)
    .lerp(dustyHaze, c.dust * 0.78)
    .lerp(nightHaze, night);
}

/** Ignore view translation so the sun stays on the horizon even at the world boundary. */
export function addSky(parent: THREE.Group, sky: Atmosphere): void {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: sky,
    vertexShader: `
      varying vec3 vRay;
      void main() {
        vRay = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      uniform vec3 uSun;
      uniform float uEvening, uNight, uCloud;
      uniform vec3 uHaze;
      varying vec3 vRay;
      float stars(vec3 ray) {
        vec3 p=ray*145.;
        vec3 h=fract(floor(p)*vec3(.1031,.103,.0973));
        h+=dot(h,h.yzx+33.33);
        float r=fract((h.x+h.y)*h.z);
        return smoothstep(.94,1.,r)*(1.-smoothstep(.04,.26,length(fract(p)-.5)));
      }
      void main() {
        vec3 ray = normalize(vRay);
        float up = max(ray.y, 0.);
        vec3 zenith = mix(vec3(.075,.37,.83), vec3(.075,.105,.34), uEvening);
        vec3 middle = mix(vec3(.265,.64,.98), vec3(.56,.29,.44), uEvening);
        zenith=mix(zenith,vec3(.002,.004,.025),uNight);
        middle=mix(middle,vec3(.011,.022,.083),uNight);
        vec3 color = mix(uHaze, middle, smoothstep(.0,.26,up));
        color = mix(color, zenith, smoothstep(.12,.52,up));
        if(uNight>0.) color += vec3(.8,.86,1.)*stars(ray)*uNight*smoothstep(.02,.18,up);
        float angle = length(ray - uSun);
        float corona = exp(-angle * 5.4);
        vec3 halo=mix(vec3(.29,.3,.23),vec3(1.28,.55,.10),uEvening);
        color += mix(halo,vec3(.024,.057,.12),uNight)*corona;
        color += mix(vec3(.65,.43,.13),vec3(.07,.13,.22),uNight)*exp(-angle*21.);
        float disc = 1. - smoothstep(.030,.034,angle);
        color = mix(color, mix(vec3(1.,1.,.72),vec3(.85,.93,1.),uNight),disc);
        color = mix(color, uHaze, uCloud);
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), material);
  dome.name = 'Sky';
  dome.frustumCulled = false;
  dome.renderOrder = 1;
  parent.add(dome);
}

export function createWater(sky: Atmosphere) {
  const clock = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...sky, uTime: clock },
    vertexShader: `
      attribute float depthBelowWater;
      uniform float uTime;
      varying vec3 vPos;
      varying float vDepth;
      void main() {
        float wave = .055 * sin(position.x * .42 + uTime * 1.6)
                   + .052 * cos(position.z * .57 + position.x * .15 + uTime * 1.9);
        vPos = position + vec3(0.,wave,0.);
        vDepth = depthBelowWater + wave;
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos,1.);
      }`,
    fragmentShader: `
      uniform vec3 uSun;
      uniform vec3 uHaze;
      uniform float uEvening, uNight, uCloud;
      uniform float uTime;
      varying vec3 vPos;
      varying float vDepth;
      void main() {
        vec3 view = cameraPosition - vPos;
        float dist = length(view);
        view /= dist;
        float t = uTime;
        vec2 p = vPos.xz;
        float swell = sin(p.x * .83 + p.y * 1.87 + t * 1.7);
        float crest = cos(p.y * 3.7 - p.x * .43 + swell * .7 - t * 2.2);
        float crossWave = sin(p.x * 1.72 + p.y * 1.3 + t * 1.28);
        float ripple = crest * .48 + swell * .30 + crossWave * .22;
        float depth = vDepth + ripple * .14;
        float deep = smoothstep(.1, 3.2, depth + sin(p.x * .087 + p.y * .13) * .35);
        vec3 color = mix(vec3(.112,.81,.65),vec3(.006,.335,.485),deep);
        color *= 1. + .065 * ripple;
        color = mix(color, color * vec3(.69,.52,.72), uEvening);
        float grazing = pow(1. - clamp(view.y,0.,1.), 6.);
        color = mix(color, mix(vec3(.03,.38,.57),vec3(.33,.205,.32),uEvening), grazing * .48);
        // A travelling band of foam follows the shoreline and shallow sandbars.
        float tide = .25 + .11 * sin(t * 1.8 + p.x * .32 + p.y * .24);
        float foam = 1. - smoothstep(.05, tide + .12, depth);
        foam += .65 * (1. - smoothstep(.015,.1,abs(depth - tide - .19))) * (.5 + .5 * crest);
        color = mix(color, vec3(.78,.98,.91), clamp(foam,0.,1.) * .9);
        color *= mix(vec3(1.),vec3(.078,.15,.26),uNight);
        color = mix(color,uHaze,uCloud*.45);
        vec3 halfDir = normalize(view + uSun);
        vec2 slope = vec2(.12 * crossWave + .045 * swell, ripple * .34);
        float sheen = pow(max(0.,dot(normalize(vec3(slope.x,1.,slope.y)),halfDir)),85.);
        float glint = smoothstep(.67,.95,ripple) * (1. - smoothstep(20.,155.,dist));
        color += vec3(.5,.79,.84) * glint * (.34-.29*uNight);
        vec3 reflection=mix(vec3(.71,.89,.95),vec3(1.,.59,.15),uEvening);
        color += mix(reflection,vec3(.28,.57,.9),uNight)*sheen*1.65*(1.-uCloud);
        color = mix(color,uHaze,smoothstep(75.,410.,dist) * .91 + smoothstep(390.,470.,dist) * .09);
        gl_FragColor = vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  });
  return { material, clock };
}
