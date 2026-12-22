// 皮肤材质：在 three.js 的物理材质上加三样东西
// 1. 次表面散射的近似：光进到皮肤里再透出来，明暗交界处偏红、不是一刀切的灰；背光时手指边缘透红
// 2. 边缘透一点暖色（半透明模式下边缘更亮更实，便于看清轮廓）
// 3. 写实手专用：顶点色分区肤色（指节偏红、指尖偏粉、掌心偏浅）+ 很细的皮肤起伏（贴在静止姿势的坐标上，动起来不会"游"）
import * as THREE from 'three';

// 只改 RE_Direct_Physical 里漫反射那一行：在正常的 N·L 之外，再补一圈"绕过明暗交界线"的偏红散射光
const SSS_LINE = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
const SSS_CODE = `${SSS_LINE}
	{
		float nl = dot( geometryNormal, directLight.direction );
		float wrapNL = saturate( ( nl + 0.6 ) / 1.6 );
		vec3 scatter = vec3( 1.0, 0.34, 0.2 );
		reflectedLight.directDiffuse += directLight.color * max( wrapNL - saturate( nl ), 0.0 ) * scatter * BRDF_Lambert( material.diffuseContribution ) * uSSS;
		float back = pow( saturate( dot( geometryViewDir, - directLight.direction ) ), 3.0 ) * ( 1.0 - saturate( nl + 0.3 ) );
		reflectedLight.directDiffuse += directLight.color * back * scatter * material.diffuseContribution * 0.35 * uSSS;
	}`;

const NOISE = `
float skHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float skNoise( vec3 x ) {
	vec3 i = floor( x ), f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( skHash( i ), skHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( skHash( i + vec3( 0, 1, 0 ) ), skHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
	            mix( mix( skHash( i + vec3( 0, 0, 1 ) ), skHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( skHash( i + vec3( 0, 1, 1 ) ), skHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
vec3 skPerturb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
	vec3 vSigmaX = normalize( dFdx( surf_pos ) ), vSigmaY = normalize( dFdy( surf_pos ) );
	vec3 R1 = cross( vSigmaY, surf_norm ), R2 = cross( surf_norm, vSigmaX );
	float fDet = dot( vSigmaX, R1 ) * faceDirection;
	vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
	return normalize( abs( fDet ) * surf_norm - vGrad );
}`;

// shared：{ rim, rimA, sss } 三个 uniform 对象，几种皮肤共用，切换显示模式时一起变
export function makeSkin(shared, { real = false } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xe9b394, roughness: 0.52, metalness: 0,
    sheen: 0.5, sheenColor: new THREE.Color(0xff9c7a), sheenRoughness: 0.55,
    clearcoat: 0.08, clearcoatRoughness: 0.55,
    vertexColors: real,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = shared.rim;
    sh.uniforms.uRimA = shared.rimA;
    sh.uniforms.uSSS = shared.sss;
    let fs = sh.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      THREE.ShaderChunk.lights_physical_pars_fragment.replace(SSS_LINE, SSS_CODE),
    );
    fs = fs.replace(
      '#include <opaque_fragment>',
      `{
        float rim = 1.0 - abs( dot( normal, normalize( vViewPosition ) ) );
        float r = pow( rim, 2.2 );
        outgoingLight += vec3( 1.0, 0.62, 0.48 ) * r * uRim;
        diffuseColor.a = mix( diffuseColor.a, uRimA, r );
      }
      #include <opaque_fragment>`,
    );
    let head = 'uniform float uRim;\nuniform float uRimA;\nuniform float uSSS;\n';
    if (real) {
      head += 'varying vec3 vBindPos;\n' + NOISE;
      // 静止姿势的坐标（米）：约 2 毫米一个起伏，再叠一层更细的；离远了细节小于一个像素就淡出，避免闪烁
      fs = fs.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          vec3 q = vBindPos * 480.0;
          float h = skNoise( q ) * 0.65 + skNoise( q * 2.9 + 7.1 ) * 0.35;
          float fw = length( fwidth( q ) );
          vec2 dH = vec2( dFdx( h ), dFdy( h ) ) * 0.22 * saturate( 1.8 - fw * 1.3 );
          normal = skPerturb( - vViewPosition, normal, dH, faceDirection );
        }`,
      );
      sh.vertexShader = 'varying vec3 vBindPos;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n\tvBindPos = position;',
      );
    }
    sh.fragmentShader = head + '\n' + fs;
  };
  m.customProgramCacheKey = () => (real ? 'skin-real' : 'skin');
  return m;
}

// 写实手的分区肤色（乘在材质颜色上，1 = 不变）：按每个顶点在各骨骼本地坐标里的位置算，再按蒙皮权重混合，过渡自然
// 模型约定：骨骼本地 -Z 指向下一个关节，+Y 指向手背；单位是米
const C_PALM = [1.05, 1.0, 1.03]; // 掌心：浅一点、偏粉
const C_KNUCKLE = [0.94, 0.8, 0.78]; // 指节背面：偏红偏深
const C_TIP = [1.03, 0.86, 0.85]; // 指尖：血色多，偏粉红
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mixInto = (c, tint, k) => { for (let i = 0; i < 3; i++) c[i] *= 1 + (tint[i] - 1) * k; };

function toneFor(name, p, out) {
  out[0] = out[1] = out[2] = 1;
  const finger = /phalanx|tip/.test(name);
  const r = finger ? 0.008 : 0.014;
  const dorsal = smooth(-0.5 * r, 0.5 * r, p.y); // 1 手背一侧，0 手心一侧
  let palm = 1 - dorsal;
  if (name === 'wrist') palm *= smooth(0.015, 0.05, -p.z); // 手腕往前臂方向逐渐回到原色，和前臂接上
  mixInto(out, C_PALM, palm);
  if (finger) {
    // 指节在每节骨头的起点（z≈0）手背一侧
    const strength = /intermediate/.test(name) ? 0.9 : /proximal/.test(name) ? 0.55 : /distal/.test(name) ? 0.5 : 0;
    const kn = dorsal * Math.exp(-((p.z / 0.0055) ** 2)) * strength;
    mixInto(out, C_KNUCKLE, kn);
    // 指尖：远端那节越往外越粉，指肚更明显
    const tipK = /tip/.test(name) ? 1 : /distal/.test(name) ? smooth(0.002, 0.018, -p.z) : 0;
    mixInto(out, C_TIP, tipK * (0.55 + 0.45 * (1 - dorsal)));
  }
  return out;
}

export function paintSkin(mesh) {
  const g = mesh.geometry, sk = mesh.skeleton;
  const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const names = sk.bones.map((b) => b.name);
  const col = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3(), c = [1, 1, 1];
  for (let i = 0; i < pos.count; i++) {
    let r = 0, gg = 0, b = 0, wsum = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w <= 0) continue;
      const j = si.getComponent(i, k);
      v.fromBufferAttribute(pos, i).applyMatrix4(sk.boneInverses[j]);
      toneFor(names[j], v, c);
      r += c[0] * w; gg += c[1] * w; b += c[2] * w; wsum += w;
    }
    wsum = wsum || 1;
    col[i * 3] = r / wsum; col[i * 3 + 1] = gg / wsum; col[i * 3 + 2] = b / wsum;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
