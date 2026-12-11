import * as THREE from 'three';
import { domeRadiusAtY, TERRARIUM } from './math';
import type { ProceduralTextureSet } from './textures';

export const LID_SEAM_Y = 1.28;

export interface VesselRig {
  root: THREE.Group;
  domeLidGroup: THREE.Group;
  lidHitProxy: THREE.Mesh;
  tableMaterial: THREE.MeshStandardMaterial;
  growRingMaterial: THREE.MeshStandardMaterial;
  condensationUniforms: {
    uTime: { value: number };
    uHumidity: { value: number };
    uRainTrickle: { value: number };
    uTint: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uMap: { value: THREE.CanvasTexture };
  };
  fresnelUniforms: {
    uRimColor: { value: THREE.Color };
    uSpecColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uOpacity: { value: number };
  };
  setNightFactor: (night: number) => void;
  dispose: () => void;
}

function buildDomeLatheProfile(
  yStart: number,
  yEnd: number,
  radiusOffset: number,
  steps: number
): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = yStart + (yEnd - yStart) * t;
    pts.push(new THREE.Vector2(domeRadiusAtY(y) + radiusOffset, y));
  }
  return pts;
}

export function createVessel(textures: ProceduralTextureSet): VesselRig {
  const root = new THREE.Group();
  root.name = 'TerrariumVessel';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // 1. Honed limestone conservatory plinth tabletop extending to the horizon fog
  const tableGeo = trackGeo(new THREE.CircleGeometry(46, 72));
  tableGeo.rotateX(-Math.PI / 2);
  const tableMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#cbc9bf'),
      map: textures.tableMap,
      bumpMap: textures.tableBump,
      bumpScale: 0.008,
      roughness: 0.88,
      metalness: 0.0,
    })
  );
  const tableMesh = new THREE.Mesh(tableGeo, tableMaterial);
  tableMesh.position.y = TERRARIUM.tableY;
  tableMesh.receiveShadow = true;
  root.add(tableMesh);

  // Soft wide ambient-occlusion contact shadow grounded beneath walnut plinth
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(8.6, 8.6));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.006;
  shadowMesh.renderOrder = 1;
  root.add(shadowMesh);

  // Shared hero architectural finishes (high roughness & metalness separation)
  const walnutMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.walnutMap,
      bumpMap: textures.walnutBump,
      bumpScale: 0.012,
      roughness: 0.62,
      metalness: 0.0,
    })
  );

  const brassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#cfb06d'),
      bumpMap: textures.brassBump,
      bumpScale: 0.003,
      metalness: 0.92,
      roughness: 0.22,
      anisotropy: 0.72,
      anisotropyRotation: 0,
      clearcoat: 0.25,
      clearcoatRoughness: 0.25,
      envMapIntensity: 1.25,
    })
  );

  const darkBronzeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#66543a'),
      metalness: 0.76,
      roughness: 0.38,
    })
  );

  // 2. Three brass leveling feet nestled evenly under the turned walnut base
  const footGeo = trackGeo(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(0.24, 0),
        new THREE.Vector2(0.26, 0.02),
        new THREE.Vector2(0.20, 0.065),
        new THREE.Vector2(0.22, 0.09),
        new THREE.Vector2(0.001, 0.09),
      ],
      20
    )
  );
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const foot = new THREE.Mesh(footGeo, brassMat);
    foot.position.set(Math.cos(angle) * 2.12, 0, Math.sin(angle) * 2.12);
    foot.castShadow = true;
    foot.receiveShadow = true;
    root.add(foot);
  }

  // 3. Turned dark-walnut circular ogee pedestal base
  const walnutProfile = [
    new THREE.Vector2(0.01, 0.032),
    new THREE.Vector2(2.44, 0.032),
    new THREE.Vector2(2.68, 0.048),
    new THREE.Vector2(2.74, 0.092),
    new THREE.Vector2(2.72, 0.145),
    new THREE.Vector2(2.61, 0.205),
    new THREE.Vector2(2.63, 0.252),
    new THREE.Vector2(2.58, 0.305),
    new THREE.Vector2(2.48, 0.335),
    new THREE.Vector2(2.38, 0.335),
    new THREE.Vector2(2.38, 0.30),
    new THREE.Vector2(0.01, 0.30),
  ];
  const walnutGeo = trackGeo(new THREE.LatheGeometry(walnutProfile, 72));
  const walnutBase = new THREE.Mesh(walnutGeo, walnutMat);
  walnutBase.castShadow = true;
  walnutBase.receiveShadow = true;
  root.add(walnutBase);

  // Subtle dark slate drainage liner plate sitting beneath the river gravel
  const linerGeo = trackGeo(new THREE.CylinderGeometry(2.40, 2.40, 0.025, 64));
  const linerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x202220,
      roughness: 0.92,
      metalness: 0.0,
    })
  );
  const linerMesh = new THREE.Mesh(linerGeo, linerMat);
  linerMesh.position.y = 0.312;
  linerMesh.receiveShadow = true;
  root.add(linerMesh);

  // 4. Chamfered brushed-brass lower retaining collar embracing the glass basin
  const collarProfile = [
    new THREE.Vector2(2.45, 0.275),
    new THREE.Vector2(2.605, 0.275),
    new THREE.Vector2(2.628, 0.298),
    new THREE.Vector2(2.612, 0.325),
    new THREE.Vector2(2.548, 0.348),
    new THREE.Vector2(2.545, 0.405),
    new THREE.Vector2(2.562, 0.422),
    new THREE.Vector2(2.535, 0.438),
    new THREE.Vector2(2.472, 0.438),
    new THREE.Vector2(2.465, 0.32),
  ];
  const collarGeo = trackGeo(new THREE.LatheGeometry(collarProfile, 72));
  const collarMesh = new THREE.Mesh(collarGeo, brassMat);
  collarMesh.castShadow = true;
  collarMesh.receiveShadow = true;
  root.add(collarMesh);

  // Six delicate brass fastener bosses anchored around the retaining collar
  const rivetWasherGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.058, 0.022, 16));
  rivetWasherGeo.rotateX(Math.PI / 2);
  const rivetCapGeo = trackGeo(new THREE.SphereGeometry(0.031, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55));
  rivetCapGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const boss = new THREE.Group();
    const r = 2.548;
    boss.position.set(Math.cos(a) * r, 0.382, Math.sin(a) * r);
    boss.lookAt(Math.cos(a) * (r + 1), 0.382, Math.sin(a) * (r + 1));
    boss.add(new THREE.Mesh(rivetWasherGeo, darkBronzeMat));
    const cap = new THREE.Mesh(rivetCapGeo, brassMat);
    cap.position.z = 0.008;
    boss.add(cap);
    root.add(boss);
  }

  // Optical glass shared PBR specular shell (keeps transparent rain, mist, ripples & fireflies crystal clear)
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#eef7f4'),
      metalness: 0.05,
      roughness: 0.032,
      ior: 1.52,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      envMapIntensity: 1.65,
      transparent: true,
      opacity: 0.115,
      depthWrite: false,
      side: THREE.FrontSide,
    })
  );

  // Subtle optical borosilicate rim sheen shader giving curved blown-glass edge legibility at all angles
  const fresnelUniforms = {
    uRimColor: { value: new THREE.Color('#cde6de') },
    uSpecColor: { value: new THREE.Color('#fff9ee') },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
    uOpacity: { value: 0.56 },
  };
  const fresnelMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: fresnelUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      vertexShader: /* glsl */ `
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uRimColor;
        uniform vec3 uSpecColor;
        uniform vec3 uSunDir;
        uniform float uOpacity;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
          float fresnel = pow(1.0 - ndotv, 3.3);
          float edgeEdge = pow(1.0 - ndotv, 7.5);

          // Crisp primary sun reflection lobe + opposite cool conservatory bounce streak
          vec3 H = normalize(normalize(uSunDir) + V);
          float spec = pow(max(dot(N, H), 0.0), 110.0) * 0.72;
          float broadSpec = pow(max(dot(N, H), 0.0), 18.0) * 0.085;

          vec3 oppDir = normalize(vec3(-uSunDir.x, 0.48, -uSunDir.z));
          vec3 H2 = normalize(oppDir + V);
          float softBounce = pow(max(dot(N, H2), 0.0), 28.0) * 0.16;

          vec3 col = uRimColor * (fresnel * 0.92 + edgeEdge * 0.62 + softBounce) + uSpecColor * (spec + broadSpec);
          float alpha = clamp((fresnel * 0.66 + edgeEdge * 0.45 + spec * 0.88 + broadSpec + softBounce * 0.68) * uOpacity, 0.0, 0.82);
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );

  // Subtle tinted borosilicate glass thickness rim bead
  const glassEdgeMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#86bcae'),
      roughness: 0.12,
      metalness: 0.05,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
  );

  // 5. Lower fixed glass soil-containment cylinder basin (y = 0.32 .. LID_SEAM_Y)
  const lowerProfile = buildDomeLatheProfile(0.32, LID_SEAM_Y, 0.0, 14);
  const lowerGlassGeo = trackGeo(new THREE.LatheGeometry(lowerProfile, 72));
  const lowerGlass = new THREE.Mesh(lowerGlassGeo, glassMat);
  lowerGlass.renderOrder = 8;
  root.add(lowerGlass);

  const lowerFresnel = new THREE.Mesh(lowerGlassGeo, fresnelMat);
  lowerFresnel.renderOrder = 9;
  root.add(lowerFresnel);

  // Thin brushed-brass mating seat ring atop the lower soil containment wall
  const seamR = domeRadiusAtY(LID_SEAM_Y) + 0.008;
  const lowerSeamGeo = trackGeo(new THREE.TorusGeometry(seamR, 0.017, 12, 84));
  lowerSeamGeo.rotateX(Math.PI / 2);
  const lowerSeamRing = new THREE.Mesh(lowerSeamGeo, brassMat);
  lowerSeamRing.position.y = LID_SEAM_Y - 0.008;
  root.add(lowerSeamRing);

  const glassLipGeo = trackGeo(new THREE.TorusGeometry(domeRadiusAtY(LID_SEAM_Y) - 0.004, 0.011, 10, 72));
  glassLipGeo.rotateX(Math.PI / 2);
  const glassLip = new THREE.Mesh(glassLipGeo, glassEdgeMat);
  glassLip.position.y = LID_SEAM_Y + 0.004;
  glassLip.renderOrder = 9;
  root.add(glassLip);

  // 6. Liftable Upper Arched Wardian Glass Cloche Lid Group
  const domeLidGroup = new THREE.Group();
  domeLidGroup.name = 'TerrariumDomeLid';
  root.add(domeLidGroup);

  // Upper glass dome mating brass flange collar
  const upperSeamGeo = trackGeo(new THREE.TorusGeometry(seamR + 0.005, 0.021, 14, 84));
  upperSeamGeo.rotateX(Math.PI / 2);
  const upperSeamRing = new THREE.Mesh(upperSeamGeo, brassMat);
  upperSeamRing.position.y = LID_SEAM_Y + 0.012;
  domeLidGroup.add(upperSeamRing);

  // Main upper blown-glass arched bell shell
  const upperProfile = buildDomeLatheProfile(LID_SEAM_Y + 0.01, TERRARIUM.domeApexY, 0.0, 36);
  const upperGlassGeo = trackGeo(new THREE.LatheGeometry(upperProfile, 72));
  const upperGlass = new THREE.Mesh(upperGlassGeo, glassMat);
  upperGlass.renderOrder = 8;
  domeLidGroup.add(upperGlass);

  const upperFresnel = new THREE.Mesh(upperGlassGeo, fresnelMat);
  upperFresnel.renderOrder = 9;
  domeLidGroup.add(upperFresnel);

  // Inset dynamic interior condensation & dew mist shader dome
  const condProfile = buildDomeLatheProfile(LID_SEAM_Y + 0.03, TERRARIUM.domeApexY - 0.02, -0.024, 28);
  const condGeo = trackGeo(new THREE.LatheGeometry(condProfile, 64));
  const condensationUniforms = {
    uTime: { value: 0 },
    uHumidity: { value: 0.14 },
    uRainTrickle: { value: 0 },
    uTint: { value: new THREE.Color('#edf4f0') },
    uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
    uSunColor: { value: new THREE.Color('#fff4de') },
    uMap: { value: textures.condensationMap },
  };
  const condMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: condensationUniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying float vHeightT;
        void main() {
          vUv = uv;
          vHeightT = uv.y;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uHumidity;
        uniform float uRainTrickle;
        uniform vec3 uTint;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform sampler2D uMap;
        varying vec2 vUv;
        varying vec3 vWorldNormal;
        varying vec3 vWorldPos;
        varying float vHeightT;

        void main() {
          if (uHumidity <= 0.005) discard;
          vec2 tileUv = vec2(vUv.x * 3.0, vUv.y * 2.1);
          vec3 staticSample = texture2D(uMap, tileUv).rgb;

          // Subtle vertical sliding droplets active during showers & storms
          vec2 dripUv = vec2(vUv.x * 4.0 + sin(vUv.y * 12.0 + vUv.x * 19.0) * 0.012, vUv.y * 2.6 + uTime * (0.04 + uRainTrickle * 0.11));
          vec3 dripSample = texture2D(uMap, dripUv).rgb;

          // Keep central viewing window slightly clearer so flora stays rich even in rain/mist
          float topBand = smoothstep(0.32, 0.92, vHeightT);
          float bottomBand = 1.0 - smoothstep(0.0, 0.34, vHeightT);
          float bandMask = clamp(0.18 + topBand * 0.74 + bottomBand * 0.44, 0.0, 1.0);

          // Grazing edges show denser glass mist thickness
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float grazing = 0.52 + 0.48 * pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1.6);

          float drops = max(staticSample.r, dripSample.r * (0.25 + uRainTrickle * 0.75));
          float haze = staticSample.b * 0.36;

          vec3 H = normalize(normalize(uSunDir) + V);
          float glint = pow(max(dot(N, H), 0.0), 22.0) * max(staticSample.g, dripSample.g) * 0.58;

          float density = (haze * 0.78 + drops * 0.74) * bandMask * grazing * uHumidity;
          vec3 col = mix(uTint, uSunColor, clamp(glint, 0.0, 0.65));
          gl_FragColor = vec4(col + uSunColor * glint * uHumidity, clamp(density, 0.0, 0.62));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })
  );
  const condDome = new THREE.Mesh(condGeo, condMat);
  condDome.renderOrder = 6;
  domeLidGroup.add(condDome);

  // 6 ultra-slender bowed brass structural meridian ribs along the arched cloche
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const curvePts: THREE.Vector3[] = [];
    const segs = 22;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = LID_SEAM_Y + 0.012 + (TERRARIUM.domeApexY - LID_SEAM_Y) * t;
      const r = domeRadiusAtY(y) + 0.015;
      curvePts.push(new THREE.Vector3(cosA * r, y, sinA * r));
    }
    const ribCurve = new THREE.CatmullRomCurve3(curvePts);
    const ribGeo = trackGeo(new THREE.TubeGeometry(ribCurve, 30, 0.0145, 8, false));
    const ribMesh = new THREE.Mesh(ribGeo, brassMat);
    domeLidGroup.add(ribMesh);
  }

  // Delicate brass shoulder fillet ring where vertical wall curves gracefully into dome arch
  const shoulderR = domeRadiusAtY(TERRARIUM.shoulderStartY) + 0.012;
  const shoulderGeo = trackGeo(new THREE.TorusGeometry(shoulderR, 0.0105, 10, 84));
  shoulderGeo.rotateX(Math.PI / 2);
  const shoulderRing = new THREE.Mesh(shoulderGeo, brassMat);
  shoulderRing.position.y = TERRARIUM.shoulderStartY;
  domeLidGroup.add(shoulderRing);

  // 7. Composite Turned Brass Oculus Crown Collar, Vent Louver & Acorn Finial Cap
  const crownGroup = new THREE.Group();
  const crownBaseProfile = [
    new THREE.Vector2(0.39, 4.53),
    new THREE.Vector2(0.555, 4.53),
    new THREE.Vector2(0.578, 4.558),
    new THREE.Vector2(0.545, 4.595),
    new THREE.Vector2(0.495, 4.618),
    new THREE.Vector2(0.40, 4.618),
    new THREE.Vector2(0.38, 4.57),
  ];
  crownGroup.add(new THREE.Mesh(trackGeo(new THREE.LatheGeometry(crownBaseProfile, 48)), brassMat));

  // Recessed bronze breather vent drum with miniature upright grille vanes
  const ventDrumGeo = trackGeo(new THREE.CylinderGeometry(0.455, 0.468, 0.10, 36));
  const ventDrum = new THREE.Mesh(ventDrumGeo, darkBronzeMat);
  ventDrum.position.y = 4.66;
  crownGroup.add(ventDrum);

  const vaneGeo = trackGeo(new THREE.BoxGeometry(0.018, 0.095, 0.03));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const vane = new THREE.Mesh(vaneGeo, brassMat);
    vane.position.set(Math.cos(a) * 0.465, 4.66, Math.sin(a) * 0.465);
    vane.rotation.y = -a;
    crownGroup.add(vane);
  }

  // Spun brass domed apex lid & acorn spire finial
  const capProfile = [
    new THREE.Vector2(0.001, 5.015),
    new THREE.Vector2(0.026, 5.005),
    new THREE.Vector2(0.056, 4.955),
    new THREE.Vector2(0.048, 4.895),
    new THREE.Vector2(0.072, 4.868),
    new THREE.Vector2(0.044, 4.848),
    new THREE.Vector2(0.11, 4.828),
    new THREE.Vector2(0.28, 4.788),
    new THREE.Vector2(0.46, 4.738),
    new THREE.Vector2(0.54, 4.706),
    new THREE.Vector2(0.525, 4.692),
    new THREE.Vector2(0.41, 4.692),
  ];
  const capMesh = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(capProfile, 48)), brassMat);
  crownGroup.add(capMesh);

  // Subtle brass pull ring cresting the finial
  const pullGeo = trackGeo(new THREE.TorusGeometry(0.095, 0.015, 10, 28));
  const pullRing = new THREE.Mesh(pullGeo, brassMat);
  pullRing.position.y = 5.09;
  crownGroup.add(pullRing);

  // Concealed circular micro botanical grow-light halo tucked under the crown rim
  const growRingGeo = trackGeo(new THREE.TorusGeometry(0.365, 0.018, 10, 40));
  growRingGeo.rotateX(Math.PI / 2);
  const growRingMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f7ead2'),
      emissive: new THREE.Color('#ffd591'),
      emissiveIntensity: 0.08,
      roughness: 0.25,
      metalness: 0.05,
    })
  );
  const growRing = new THREE.Mesh(growRingGeo, growRingMaterial);
  growRing.position.y = 4.525;
  crownGroup.add(growRing);

  // Simplified invisible click proxy on the brass finial/crown to lift or close the glass cloche
  const lidHitGeo = trackGeo(new THREE.CylinderGeometry(0.68, 0.68, 0.72, 16));
  const lidHitMat = trackMat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const lidHitProxy = new THREE.Mesh(lidHitGeo, lidHitMat);
  lidHitProxy.position.y = 4.82;
  lidHitProxy.name = 'LidHitProxy';
  crownGroup.add(lidHitProxy);

  domeLidGroup.add(crownGroup);

  const setNightFactor = (night: number) => {
    growRingMaterial.emissiveIntensity = 0.06 + night * 2.45;
    shadowMat.opacity = 0.78 - night * 0.24;
  };

  return {
    root,
    domeLidGroup,
    lidHitProxy,
    tableMaterial,
    growRingMaterial,
    condensationUniforms,
    fresnelUniforms,
    setNightFactor,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
