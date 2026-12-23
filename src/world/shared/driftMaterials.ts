import * as THREE from 'three';

// One quad per section. Adjacent sections share their edge positions, including
// around bends. The cross-section has two narrow tread grooves and soft edges.
export function rubberMaterial(now: THREE.Uniform<number>, lifetime: number) {
  return new THREE.ShaderMaterial({
    uniforms: { now, lifetime: { value: lifetime } },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    vertexShader: `
      uniform float now, lifetime;
      attribute vec4 startPoint, endPoint, edges;
      varying vec2 trail;
      void main() {
        float age = (now - startPoint.w) / lifetime;
        vec3 point = mix(startPoint.xyz, endPoint.xyz, uv.y);
        point.xz += position.x * mix(edges.xy, edges.zw, uv.y);
        vec4 eye = modelViewMatrix * vec4(point, 1.);
        float fade = max(0., 1. - age * age) * (1. - smoothstep(85., 155., -eye.z));
        trail = vec2(position.x, endPoint.w * fade);
        gl_Position = age < 1. ? projectionMatrix * eye : vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: `
      varying vec2 trail;
      void main() {
        float x = abs(trail.x);
        float tread = .65 + .35 * smoothstep(.03, .13, abs(x - .42));
        float alpha = trail.y * tread * (1. - smoothstep(.72, 1., x));
        gl_FragColor = vec4(.005, .006, .009, alpha);
        #include <colorspace_fragment>
      }`,
  });
}

// Billboards expand from the contact patch, lose horizontal velocity, then
// disperse. Each puff has its own rotation and a soft, irregular silhouette.
export function smokeMaterial(now: THREE.Uniform<number>, light: THREE.Uniform<number>) {
  return new THREE.ShaderMaterial({
    uniforms: { now, light },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float now, light;
      attribute vec4 origin, motion, tint;
      varying vec4 colorAlpha;
      varying vec2 local;
      varying float height;
      void main() {
        float age = now - origin.w;
        float t = clamp(age / motion.w, 0., 1.);
        float power = tint.w;
        vec3 point = origin.xyz;
        point.xz += motion.xz * (1. - exp(-2.6 * age)) / 2.6;
        point.y += motion.y * age;
        vec4 eye = modelViewMatrix * vec4(point, 1.);
        float size = (.16 + 1.35 * pow(t, .72)) * (.62 + power * .58);
        eye.xy += position.xy * size;
        height = .06 + motion.y * age + size * dot(position.xy, viewMatrix[1].xy);
        float spin = origin.w * 13. + motion.x + t * (motion.z + 1.) * .55;
        float c = cos(spin), s = sin(spin);
        local = mat2(c, -s, s, c) * position.xy;
        float opacity = (.11 + .38 * power) * smoothstep(0., .045, t) *
          (1. - smoothstep(.1, 1., t)) * smoothstep(1., 3.5, -eye.z);
        colorAlpha = vec4(tint.rgb * (1. - .39 * light), opacity);
        gl_Position = t < 1. ? projectionMatrix * eye : vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: `
      varying vec4 colorAlpha;
      varying vec2 local;
      varying float height;
      void main() {
        vec2 p = local + .095 * sin(local.yx * 7. + vec2(1.3, 2.4));
        float cloud = 1. - smoothstep(.14, .89, length(p));
        float fade = smoothstep(.0, .32, height);
        gl_FragColor = vec4(colorAlpha.rgb * (.84 + .16 * cloud), colorAlpha.a * cloud * fade);
        #include <colorspace_fragment>
      }`,
  });
}
