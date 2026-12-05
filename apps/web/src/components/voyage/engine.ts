// 메인 지도 엔진: 책상 위 장난감 지구. 시안 docs/prototype/busan-voyage-planet.html을 옮겼다.
// 카메라는 확대·축소와 초점만. 배·항구·지구 위 한 곳을 누르면 그리로 날아간다. 해는 리플레이 시각대로 돈다.
// 성능: 지구는 셰이더 하나(육지 마스크 한 장 + 동아시아 정밀 마스크 한 장), 나무·산·구름은 인스턴스, 배는 배마다 메시 하나.
// React는 패널 뼈대만 그리고, 이 파일이 그 안의 내용·캔버스·라벨을 직접 갱신한다(매 프레임 DOM을 만지므로 상태로 두지 않는다).
import * as THREE from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { ReplayControlRequest, ReplayStatus, ShipState, ShipTrackResponse, WsServerMessage, ZonesResponse } from "@busan-voyage/shared";
import {
  DESERTS, FALLBACK_ZONES, GHOST_ROUTES, MOUNTAINS, PORTS, SHIP_SAMPLES, TOUR_TEXT, WHALES,
  covBadge, fmtCov, zonesFromGeoJson, type LonLat, type ShipSample, type Zone,
} from "./data";
import { REPLAY_CONTROLS, apiUrl, getJson, wsUrl } from "./api";
import { fleetMark, shipHolding, type MapHoldings } from "@/lib/lease/holding";

declare global {
  interface Window {
    /** 육지를 다 그렸으면 true. 화면 시험이 기다린다. */
    __voyageReady?: boolean;
  }
}

/** world-atlas@2.0.2 land-50m(Natural Earth, 공용). public/geo에 둔다. */
const LAND_URL = "/geo/land-50m.json";

const HEX = { ink: "#2E3A59", gold: "#FFC93C", scrub: "#FF8A3D" };
const V3 = THREE.Vector3;
const Col = THREE.Color;
const sstep = THREE.MathUtils.smoothstep;
const D2R = Math.PI / 180;
type V3 = THREE.Vector3;

// 경위도 → 지구 표면(반지름 1). SphereGeometry의 텍스처 방향과 맞춘다.
const ll2v = (lon: number, lat: number, r = 1, o = new V3()) => {
  const a = lon * D2R, b = lat * D2R;
  return o.set(Math.cos(b) * Math.cos(a) * r, Math.sin(b) * r, -Math.cos(b) * Math.sin(a) * r);
};
const hav = (a: LonLat, b: LonLat) => {
  const R = 6371, dl = (b[1] - a[1]) * D2R, dn = (b[0] - a[0]) * D2R;
  const s = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};
const mulberry = (seed: number) => () => {
  let a = seed | 0;
  a = (a + 0x6d2b79f5) | 0;
  seed = a;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** innerHTML에 넣는 글자. 선박 이름·구역 이름은 서버 값이다. */
const esc = (v: string | number) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const desertK = (x: number, y: number) =>
  Math.max(0, ...DESERTS.map((b) => sstep(Math.min(x - b[0], b[2] - x, y - b[1], b[3] - y), 0, 4)));

interface RoutePt { lo: number; la: number; n: V3; d: number }
/** wd: 경유점(입력 wp)마다 처음부터 잰 거리(km). 항적 시각을 거리로 바꿀 때 쓴다 */
interface Route { L: number; pts: RoutePt[]; step: number; wd: Float64Array }
interface Head { lo: number; la: number; n: V3; t: V3 }
interface Moving {
  holder: THREE.Group;
  body: THREE.Group;
  fwd: V3;
  route: Route;
  d: number;
  seed: number;
  h: Head;
}
/** 주변 회색 배: 서버가 주지 않아 정한 속력으로 데모 항로를 돈다 */
interface Ghost extends Moving { kn: number }
/** 리스 선박: 위치·ECA·게이지는 서버 값(st), 항적은 서버 /track(range=all) */
interface Lease extends Moving {
  id: string;
  st: ShipState;
  sample: ShipSample | null;
  /** 항적 점마다 시각(ms). route.wd와 짝이다 */
  times: Float64Array;
  band: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshToonMaterial>;
  ring: THREE.Mesh;
  rib: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  lab: Label;
  labHtml: string;
}
/** 한 번에 그릴 수 있는 리스 선박 수(연기·불빛 버퍼 크기). 넘는 배는 그리지 않는다 */
const MAX_LEASE = 8;
interface Label {
  e: HTMLDivElement;
  n: V3 | null;
  obj: Lease | null;
  vis: boolean;
  ok: boolean;
  cls: string;
  dk: boolean;
  pr: number;
  w: number;
  h: number;
  x: number;
  y: number;
  port?: [number, number, number];
}

export interface Voyage {
  /** 모두 치운다 */
  stop(): void;
  /** 「내 보유」(패널·함대 목록)를 바꾼다. 데모면 샘플, 체인이면 지갑의 실제 보유(DES-940, lib/lease/holding.ts) */
  setHoldings(h: MapHoldings): void;
}

/** 지도를 root 안에 띄운다. holdings는 처음 「내 보유」 상태 */
export function startVoyage(root: HTMLElement, holdings: MapHoldings): Voyage {
  let disposed = false;
  const offs: (() => void)[] = [];
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  };
  const cancel = (id: number | undefined) => { if (id !== undefined) { clearTimeout(id); timers.delete(id); } };
  function listen<K extends keyof WindowEventMap>(t: Window, ev: K, fn: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions): void;
  function listen<K extends keyof HTMLElementEventMap>(t: HTMLElement, ev: K, fn: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions): void;
  function listen(t: EventTarget, ev: string, fn: (e: never) => void, o?: AddEventListenerOptions) {
    const f = fn as unknown as EventListener;
    t.addEventListener(ev, f, o);
    offs.push(() => t.removeEventListener(ev, f, o));
  }
  const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const e = root.querySelector<T>("#" + id);
    if (!e) throw new Error(`#${id} 없음`);
    return e;
  };

  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const MOB = matchMedia("(max-width: 760px)").matches;
  const Q = new URLSearchParams(location.search);
  const rnd = mulberry(7);

  // ---------- 장면 ----------
  const stage = $("stage");
  let DPR = Math.min(devicePixelRatio || 1, 1.5);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setClearColor(0, 0);
  renderer.setPixelRatio(DPR);
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.005, 300);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7f86c9, 1.1));
  const sun = new THREE.DirectionalLight(0xfff6e8, 2.2);
  scene.add(sun);
  const sunD = new V3(1, 0, 0);
  const GM = new THREE.DataTexture(new Uint8Array([105, 180, 255]), 3, 1, THREE.RedFormat);
  GM.minFilter = GM.magFilter = THREE.NearestFilter;
  GM.needsUpdate = true;
  const toon = () => new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: GM });

  // ---------- 지구 ----------
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;
  const earthU = {
    wM: { value: blank as THREE.Texture },
    rM: { value: blank as THREE.Texture },
    rBox: { value: new THREE.Vector4(94, -6, 150, 50) },
    rOn: { value: 0 },
    sunD: { value: sunD },
    alt: { value: 3 },
    t: { value: 0 },
  };
  const deserts = DESERTS.map((b) => `d=max(d,bx(p,vec4(${b.map((x) => x.toFixed(1)).join(",")})));`).join("");
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(1, 192, 96),
    new THREE.ShaderMaterial({
      uniforms: earthU,
      vertexShader: `varying vec3 vP;varying vec2 vUv;void main(){vP=position;vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D wM,rM;uniform vec4 rBox;uniform vec3 sunD;uniform float alt,t,rOn;varying vec3 vP;varying vec2 vUv;
vec3 L(vec3 c){return pow(c,vec3(2.2));}
float h31(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float bx(vec2 p,vec4 b){vec2 d=min(p-b.xy,b.zw-p);return min(d.x,d.y);}
float desert(vec2 p){float d=-99.;${deserts}return d;}
float rw;vec2 ru;
// 흐린 마스크: 전 지구 한 장과 동아시아 정밀 한 장을 같은 '도' 단위 흐림으로 맞춰 섞는다
float B(float l){float a=textureLod(wM,vUv,l).r;return rw>0.?mix(a,textureLod(rM,ru,l+1.68).r,rw):a;}
void main(){
 vec3 n=normalize(vP),V=normalize(cameraPosition-vP);
 vec2 ll=vec2(vUv.x*360.-180.,vUv.y*180.-90.);ru=(ll-rBox.xy)/(rBox.zw-rBox.xy);
 rw=rOn*smoothstep(0.,.03,min(min(ru.x,1.-ru.x),min(ru.y,1.-ru.y)));
 float m=texture2D(wM,vUv).r;if(rw>0.)m=mix(m,texture2D(rM,ru).r,rw);
 float b0=B(.5),b1=B(2.5),b2=B(4.),b3=B(5.5);
 float aa=fwidth(m)+1e-4,land=smoothstep(.5-aa,.5+aa,m);
 float nz=n3(n*6.)*.6+n3(n*17.)*.4;
 // 바다: 깊이 세 단
 float e3=fwidth(b3)+.002,e2=fwidth(b2)+.002;
 vec3 sea=L(vec3(.25,.56,.89));
 sea=mix(sea,L(vec3(.35,.73,.95)),smoothstep(.06-e3,.06+e3,b3));
 sea=mix(sea,L(vec3(.56,.89,.93)),smoothstep(.22-e2,.22+e2,b2));
 // 해안을 따라 숨쉬는 물결 고리
 float w1=fwidth(b1)*2.2+1e-4,w2=fwidth(b2)*2.+1e-4;
 float f1=1.-smoothstep(w1*.35,w1,abs(b1-(.3+.05*sin(t*1.7))));
 float f2=1.-smoothstep(w2*.35,w2,abs(b2-(.12+.03*sin(t*1.7-1.6))));
 sea=mix(sea,vec3(1.),f1*.85);sea=mix(sea,vec3(1.),f2*.45);
 // 경위선(바다에만 옅게)
 vec2 g=abs(fract(ll/15.+.5)-.5)*15.,gw=fwidth(ll)*1.3;
 sea=mix(sea,vec3(1.),(1.-min(smoothstep(0.,gw.x,g.x),smoothstep(0.,gw.y,g.y)))*.16);
 // 땅
 float alat=abs(ll.y);
 vec3 lc=mix(L(vec3(.55,.83,.43)),L(vec3(.40,.72,.37)),smoothstep(.35,.7,nz));
 lc=mix(lc,L(vec3(.68,.85,.54)),smoothstep(42.,56.,alat));
 float dz=desert(ll)+(nz-.5)*5.+(n3(n*45.)-.5)*1.6,de=fwidth(dz)+.05;
 lc=mix(lc,mix(L(vec3(.99,.86,.56)),L(vec3(.95,.76,.47)),step(.55,nz)),smoothstep(1.2-de,1.2+de,dz));
 lc=mix(lc,L(vec3(.96,.97,1.)),smoothstep(60.,66.,alat+(nz-.5)*6.));
 lc=mix(L(vec3(1.,.91,.67)),lc,smoothstep(.7,.86,b0));
 vec3 col=mix(sea,lc,land);
 col=mix(col,L(vec3(.20,.32,.40)),(1.-smoothstep(aa*.6,aa*2.2,abs(m-.5)))*.8);
 // 빛: 두 톤 낮, 파란 밤, 노을 띠, 가장자리 하늘빛
 float s=dot(n,sunD),day=smoothstep(-.06,.1,s);
 vec3 dayC=col*mix(.8,1.,smoothstep(.05,.4,s));
 vec3 nightC=col*vec3(.30,.34,.62)+L(vec3(.10,.11,.24));
 col=mix(nightC,dayC,day);
 col+=L(vec3(1.,.6,.5))*exp(-s*s*120.)*.2;
 float fr=pow(1.-max(dot(n,V),0.),3.);col+=L(vec3(.6,.8,1.))*fr*(.12+.25*day);
 gl_FragColor=vec4(col,1.);
 #include <colorspace_fragment>
}`,
    }),
  );
  scene.add(earth);
  // 만화 외곽선과 하늘빛 테두리
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.012, 96, 48), new THREE.MeshBasicMaterial({ color: HEX.ink, side: THREE.BackSide })));
  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(1.035, 96, 48),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { sunD: { value: sunD } },
        vertexShader: `varying vec3 vN,vW;void main(){vN=normalize(normalMatrix*normal);vW=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform vec3 sunD;varying vec3 vN,vW;void main(){float i=pow(max(.62+dot(vN,vec3(0,0,1.)),0.),5.)*1.1;float d=.45+.55*smoothstep(-.3,.4,dot(vW,sunD));
   gl_FragColor=vec4(vec3(.55,.75,1.)*i*d,1.);
   #include <colorspace_fragment>
  }`,
      }),
    ),
  );
  // 별: 동글동글, 반짝반짝
  const stars = (() => {
    const n = 900, p = new Float32Array(n * 3), a = new Float32Array(n), sz = new Float32Array(n), c = new Float32Array(n * 3);
    const pal = ["#FFFFFF", "#FFE8A3", "#CDE3FF", "#FFD1E8"].map((h) => new Col(h));
    for (let i = 0; i < n; i++) {
      const v = new V3().randomDirection().multiplyScalar(120);
      p.set([v.x, v.y, v.z], i * 3);
      a[i] = rnd() * 6.28;
      sz[i] = rnd() < 0.08 ? 6 : 2.6 + rnd() * 1.4;
      const k = pal[i % 4];
      c.set([k.r, k.g, k.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("a", new THREE.BufferAttribute(a, 1));
    g.setAttribute("sz", new THREE.BufferAttribute(sz, 1));
    g.setAttribute("col", new THREE.BufferAttribute(c, 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { dpr: { value: DPR }, t: { value: 0 } },
      vertexShader: "attribute float a,sz;attribute vec3 col;varying float va;varying vec3 vc;uniform float dpr,t;void main(){va=.55+.45*sin(t*1.3+a*3.);vc=col;gl_PointSize=sz*dpr;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "varying float va;varying vec3 vc;void main(){float r=length(gl_PointCoord-.5);if(r>.5)discard;gl_FragColor=vec4(vc,va*(1.-smoothstep(.25,.5,r)));}",
    }));
    scene.add(m);
    return m;
  })();

  // ---------- 육지 마스크(world-atlas 50m) ----------
  interface Topo {
    transform: { scale: [number, number]; translate: [number, number] };
    arcs: [number, number][][];
    objects: { land: TopoGeom };
  }
  type TopoGeom =
    | { type: "GeometryCollection"; geometries: TopoGeom[] }
    | { type: "Polygon"; arcs: number[][] }
    | { type: "MultiPolygon"; arcs: number[][][] };
  function topoRings(topo: Topo): LonLat[][] {
    const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
    const arcs = topo.arcs.map((a) => {
      let x = 0, y = 0;
      return a.map(([dx, dy]): LonLat => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
    });
    const arc = (i: number) => (i < 0 ? arcs[~i].slice().reverse() : arcs[i]);
    const ring = (ids: number[]) => {
      const out: LonLat[] = [];
      ids.forEach((i, k) => { const a = arc(i); out.push(...(k ? a.slice(1) : a)); });
      return out;
    };
    const rings: LonLat[][] = [];
    const geom = (o: TopoGeom) => {
      if (o.type === "GeometryCollection") o.geometries.forEach(geom);
      else if (o.type === "Polygon") o.arcs.forEach((r) => rings.push(ring(r)));
      else o.arcs.forEach((p) => p.forEach((r) => rings.push(ring(r))));
    };
    geom(topo.objects.land);
    return rings;
  }
  function ctx2d(c: HTMLCanvasElement) {
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) throw new Error("2d 캔버스를 만들 수 없음");
    return g;
  }
  function maskCanvas(rings: LonLat[][], W: number, H: number, fx: (lo: number) => number, fy: (la: number) => number) {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = ctx2d(c);
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    const p = new Path2D();
    for (const r of rings) {
      r.forEach(([lo, la], i) => { const x = fx(lo), y = fy(la); if (i) p.lineTo(x, y); else p.moveTo(x, y); });
      p.closePath();
    }
    g.fillStyle = "#fff"; g.fill(p, "evenodd");
    return c;
  }
  const canvasTex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return t;
  };
  let isLand: (lo: number, la: number) => boolean = () => false;
  async function buildLand() {
    const res = await fetch(LAND_URL);
    if (!res.ok) throw new Error(`육지 지도 ${res.status}`);
    const rings = topoRings((await res.json()) as Topo);
    if (disposed) return;
    const wc = maskCanvas(rings, 4096, 2048, (lo) => ((lo + 180) / 360) * 4096, (la) => ((90 - la) / 180) * 2048);
    const rc = maskCanvas(rings, 2048, 2048, (lo) => ((lo - 94) / 56) * 2048, (la) => ((50 - la) / 56) * 2048);
    earthU.wM.value = canvasTex(wc);
    earthU.rM.value = canvasTex(rc);
    earthU.rOn.value = 1;
    const tc = document.createElement("canvas");
    tc.width = 2048; tc.height = 1024;
    const tg = ctx2d(tc);
    tg.drawImage(wc, 0, 0, 2048, 1024);
    const wd = tg.getImageData(0, 0, 2048, 1024).data, rd = ctx2d(rc).getImageData(0, 0, 2048, 2048).data;
    const landW = (lo: number, la: number) => {
      const x = ((Math.floor(((lo + 180) / 360) * 2048) % 2048) + 2048) % 2048;
      const y = Math.min(1023, Math.max(0, Math.floor(((90 - la) / 180) * 1024)));
      return wd[(y * 2048 + x) * 4] > 127;
    };
    const inR = (lo: number, la: number) => lo > 94.2 && lo < 149.8 && la > -5.8 && la < 49.8;
    isLand = (lo, la) => {
      if (!inR(lo, la)) return landW(lo, la);
      const x = Math.floor(((lo - 94) / 56) * 2048), y = Math.floor(((50 - la) / 56) * 2048);
      return rd[(y * 2048 + x) * 4] > 127;
    };
    plantProps(inR);
  }

  // ---------- 작은 모형들 ----------
  function part(g0: THREE.BufferGeometry, col: string, x: number, y: number, z: number) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (g.attributes.uv) g.deleteAttribute("uv");
    g.translate(x, y, z);
    const c = new Col(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    return g;
  }
  const merge = (gs: THREE.BufferGeometry[]) => {
    const g = mergeGeometries(gs);
    if (!g) throw new Error("모형 합치기 실패");
    return g;
  };
  const _t = new V3(), _b = new V3(), Y = new V3(0, 1, 0), X = new V3(1, 0, 0);
  function basisAt(n: V3, ang: number, M: THREE.Matrix4) {
    _t.crossVectors(Math.abs(n.y) > 0.98 ? X : Y, n).normalize();
    _b.crossVectors(n, _t);
    _t.multiplyScalar(Math.cos(ang)).addScaledVector(_b, Math.sin(ang));
    _b.crossVectors(_t, n);
    return M.makeBasis(_t, n, _b);
  }
  function instanced<T>(geo: THREE.BufferGeometry, list: T[], place: (p: T, M: THREE.Matrix4, c: THREE.Color) => boolean) {
    const m = new THREE.InstancedMesh(geo, toon(), list.length), M = new THREE.Matrix4(), c = new Col();
    list.forEach((p, i) => { const r = place(p, M, c); m.setMatrixAt(i, M); if (r) m.setColorAt(i, c); });
    m.frustumCulled = false;
    scene.add(m);
    return m;
  }
  const pineGeo = merge([part(new THREE.ConeGeometry(0.36, 0.85, 6), "#2FA36B", 0, 0.62, 0), part(new THREE.CylinderGeometry(0.07, 0.08, 0.3, 5), "#9B6B43", 0, 0.15, 0)]);
  const roundGeo = merge([part(new THREE.IcosahedronGeometry(0.36, 0), "#5FCB69", 0, 0.62, 0), part(new THREE.CylinderGeometry(0.07, 0.08, 0.32, 5), "#9B6B43", 0, 0.16, 0)]);
  const mtnGeo = merge([
    part(new THREE.ConeGeometry(0.55, 1, 7), "#A8916F", 0, 0.5, 0), part(new THREE.ConeGeometry(0.23, 0.42, 7), "#FFFFFF", 0, 0.8, 0),
    part(new THREE.ConeGeometry(0.4, 0.7, 7), "#93B66E", 0.42, 0.35, 0.18), part(new THREE.ConeGeometry(0.15, 0.27, 7), "#FFFFFF", 0.42, 0.6, 0.18),
  ]);
  const villGeo = merge(
    ([[0, 0, "#FF8A80"], [0.85, 0.45, "#6EC6FF"], [-0.7, 0.55, "#FFD166"], [0.15, -0.85, "#7ED9A0"]] as [number, number, string][]).flatMap(([x, z, c]) => {
      const r = new THREE.ConeGeometry(0.5, 0.42, 4);
      r.rotateY(Math.PI / 4);
      return [part(new THREE.BoxGeometry(0.6, 0.5, 0.6), "#FFF6E6", x, 0.25, z), part(r, c, x, 0.71, z)];
    }),
  );
  let treeN = 0;
  function plantProps(inR: (lo: number, la: number) => boolean) {
    const near = (lo: number, la: number, d: number) => isLand(lo, la) && isLand(lo + d, la) && isLand(lo - d, la) && isLand(lo, la + d) && isLand(lo, la - d);
    const nearMtn = (x: number, y: number) => MOUNTAINS.some(([a, b, s]) => Math.hypot(x - a, (y - b) * 1.1) < s * 1.2);
    const pines: LonLat[] = [], rounds: LonLat[] = [];
    const scatter = (lo0: number, lo1: number, la0: number, la1: number, st: number, skip: (x: number, y: number) => boolean) => {
      for (let la = la0; la < la1; la += st) {
        const c = Math.max(0.2, Math.cos(la * D2R)), sl = st / c;
        for (let lo = lo0; lo < lo1; lo += sl) {
          const x = lo + (rnd() - 0.5) * sl * 0.9, y = la + (rnd() - 0.5) * st * 0.9;
          if (skip(x, y) || Math.abs(y) > 64 || desertK(x, y) > 0.3 || nearMtn(x, y)) continue;
          if (!near(x, y, inR(x, y) ? 0.12 : 0.45)) continue;
          (Math.abs(y) > 42 || rnd() < 0.3 ? pines : rounds).push([x, y]);
        }
      }
    };
    scatter(94, 150, -6, 50, 0.42, () => false);
    scatter(-180, 180, -56, 72, 1.5, inR);
    treeN = pines.length + rounds.length;
    const put = (p: LonLat, M: THREE.Matrix4, c: THREE.Color, base: number) => {
      const n = ll2v(p[0], p[1]), s = base * (0.8 + rnd() * 0.45);
      basisAt(n, rnd() * 6.28, M).scale(new V3(s, s, s)).setPosition(n.multiplyScalar(0.9996));
      c.setHSL(0, 0, 0.88 + rnd() * 0.24);
      return true;
    };
    instanced(pineGeo, pines, (p, M, c) => put(p, M, c, 0.0048));
    instanced(roundGeo, rounds, (p, M, c) => put(p, M, c, 0.0046));
    instanced(mtnGeo, MOUNTAINS, (p, M) => {
      const n = ll2v(p[0], p[1]), s = p[2] * 0.024;
      basisAt(n, p[0], M).scale(new V3(s, s, s)).setPosition(n.multiplyScalar(0.999));
      return false;
    });
    instanced(villGeo, PORTS, (p, M) => {
      const n = ll2v(p[1], p[2]), s = 0.0032;
      basisAt(n, p[1] * 0.3, M).scale(new V3(s, s, s)).setPosition(n.multiplyScalar(1.0002));
      return false;
    });
  }
  // 구름: 초점 가까이 오면 퐁 사라진다
  const cloudGeo = merge(
    ([[0, 0, 0, 0.5], [0.46, -0.06, 0.08, 0.38], [-0.46, -0.08, -0.04, 0.36], [0.12, 0.2, -0.12, 0.34], [-0.16, 0.12, 0.2, 0.3]] as [number, number, number, number][]).map(([x, y, z, r]) =>
      part(new THREE.IcosahedronGeometry(r, 1), "#FFFFFF", x, y, z),
    ),
  );
  cloudGeo.scale(1, 0.72, 1);
  const CLOUDS: { n: V3; s: number; a: number; v: number }[] = [];
  for (let i = 0; i < 34; i++) {
    const la = (rnd() * 2 - 1) * 58, lo = rnd() * 360 - 180;
    CLOUDS.push({ n: ll2v(lo, la), s: 0.034 + rnd() * 0.03, a: rnd() * 6.28, v: 0 });
  }
  const clouds = new THREE.InstancedMesh(cloudGeo, toon(), CLOUDS.length);
  clouds.frustumCulled = false;
  scene.add(clouds);
  const cloudAxis = new V3(0.15, 1, 0).normalize();
  // 고래
  const sph = (r: number, w: number, h: number, sx: number, sy: number, sz: number) => { const g = new THREE.SphereGeometry(r, w, h); g.scale(sx, sy, sz); return g; };
  const flipper = new THREE.BoxGeometry(0.36, 0.08, 0.13);
  flipper.rotateZ(0.35);
  const whaleGeo = merge([
    part(sph(0.5, 16, 10, 1.25, 0.52, 0.62), "#4C73C4", 0, 0, 0),
    part(sph(0.5, 16, 10, 1.1, 0.36, 0.5), "#DDE9FF", 0.06, -0.08, 0),
    part(flipper, "#4C73C4", -0.72, 0.1, 0),
    part(sph(0.5, 12, 8, 0.16, 0.05, 0.5), "#4C73C4", -0.9, 0.2, 0),
    part(new THREE.SphereGeometry(0.04, 8, 6), HEX.ink, 0.42, 0.1, 0.22),
    part(new THREE.SphereGeometry(0.04, 8, 6), HEX.ink, 0.42, 0.1, -0.22),
  ]);
  const whaleMat = toon();
  const WH = WHALES.map(([lo, la], i) => {
    const holder = new THREE.Group(), body = new THREE.Mesh(whaleGeo, whaleMat);
    holder.add(body);
    const n = ll2v(lo, la);
    basisAt(n, i * 1.7, new THREE.Matrix4()).decompose(new V3(), holder.quaternion, new V3());
    holder.position.copy(n);
    scene.add(holder);
    return { holder, body, n, ph: i * 1.9 };
  });

  // ---------- ECA: 서버 /api/zones. 닿지 않으면 FALLBACK_ZONES를 그렸다가, 서버 구역이 오면 바꿔 그린다 ----------
  const lineMats: LineMaterial[] = [];
  let zonesFrom: "" | "fallback" | "server" = "";
  const zoneObjs: THREE.Object3D[] = [], zoneLabs: Label[] = [];
  function buildZones(zones: Zone[], server: boolean) {
    if (disposed || zonesFrom === "server" || (!server && zonesFrom)) return;
    zonesFrom = server ? "server" : "fallback";
    for (const o of zoneObjs.splice(0)) {
      scene.remove(o);
      const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      m.geometry.dispose();
      m.material.dispose();
      const i = lineMats.indexOf(m.material as LineMaterial);
      if (i >= 0) lineMats.splice(i, 1);
    }
    for (const l of zoneLabs.splice(0)) { l.e.remove(); labels.splice(labels.indexOf(l), 1); }
    const geos: THREE.BufferGeometry[] = [], seg: number[] = [];
    for (const z of zones) {
      for (const poly of z.polys) {
        const g = new THREE.ShapeGeometry(new THREE.Shape(poly.map(([lo, la]) => new THREE.Vector2(lo, la))));
        const p = g.attributes.position, ll = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
          const lo = p.getX(i), la = p.getY(i);
          ll[i * 2] = lo; ll[i * 2 + 1] = la;
          const v = ll2v(lo, la, 1.0007);
          p.setXYZ(i, v.x, v.y, v.z);
        }
        g.setAttribute("ll", new THREE.BufferAttribute(ll, 2));
        g.deleteAttribute("uv");
        g.deleteAttribute("normal");
        geos.push(g);
        const pts = [...poly, poly[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          const [a0, b0] = pts[i], [a1, b1] = pts[i + 1];
          for (let k = 0; k < 8; k++) {
            const u = k / 8, v = (k + 1) / 8;
            const A = ll2v(a0 + (a1 - a0) * u, b0 + (b1 - b0) * u, 1.0009), B = ll2v(a0 + (a1 - a0) * v, b0 + (b1 - b0) * v, 1.0009);
            seg.push(A.x, A.y, A.z, B.x, B.y, B.z);
          }
        }
      }
      // 이름표는 구역의 첫 고리 아래쪽 가운데
      const p0 = z.polys[0];
      if (p0) {
        let cx = 0;
        p0.forEach((q) => (cx += q[0]));
        zoneLabs.push(addL(esc(z.name + (z.sub ? " · " + z.sub : "")), "zone", ll2v(cx / p0.length, Math.min(...p0.map((q) => q[1])) - 0.25), null, 3));
      }
    }
    if (!geos.length) return;
    const fill = new THREE.Mesh(merge(geos), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: "attribute vec2 ll;varying vec2 v;void main(){v=ll;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "varying vec2 v;void main(){float s=fract((v.x+v.y)*4.),w=fwidth((v.x+v.y)*4.)*1.2;float h=smoothstep(.45-w,.45,s)-smoothstep(.85,.85+w,s);gl_FragColor=vec4(mix(vec3(1.,.89,.87),vec3(.94,.33,.31),h),.55+.3*h);}",
    }));
    const lm = new LineMaterial({ color: 0xf0544f, linewidth: 3 });
    lm.resolution.set(innerWidth, innerHeight);
    lineMats.push(lm);
    const edge = new LineSegments2(new LineSegmentsGeometry().setPositions(seg), lm);
    zoneObjs.push(fill, edge);
    scene.add(fill, edge);
  }

  // ---------- 항로 ----------
  // 경유점(또는 AIS 항적 점)을 4km 간격으로 다시 나눈다. 같은 자리 점(정박)이 이어져도 0으로 나누지 않는다
  function mkRoute(wp0: LonLat[]): Route {
    const wp = wp0.length > 1 ? wp0 : [wp0[0], wp0[0]];
    const seg: number[] = [], wd = new Float64Array(wp.length);
    let L = 0;
    for (let i = 0; i < wp.length - 1; i++) { const d = hav(wp[i], wp[i + 1]); seg.push(d); L += d; wd[i + 1] = L; }
    const n = Math.max(1, Math.ceil(L / 4)), pts: RoutePt[] = [];
    let si = 0, acc = 0;
    for (let i = 0; i <= n; i++) {
      const d = (i * L) / n;
      while (si < seg.length - 1 && acc + seg[si] < d) { acc += seg[si]; si++; }
      const f = seg[si] > 0 ? Math.min(1, (d - acc) / seg[si]) : 0, a = wp[si], b = wp[si + 1], lo = a[0] + (b[0] - a[0]) * f, la = a[1] + (b[1] - a[1]) * f;
      pts.push({ lo, la, n: ll2v(lo, la), d });
    }
    return { L, pts, step: L / n || 1, wd };
  }
  const mkHead = (): Head => ({ lo: 0, la: 0, n: new V3(), t: new V3() });
  /** 항로 위 거리 d의 위치를 o에 쓴다(매 프레임 부르므로 새로 만들지 않는다) */
  const at = (r: Route, d: number, o: Head): Head => {
    const i = Math.min(r.pts.length - 2, Math.max(0, Math.floor(d / r.step))), a = r.pts[i], b = r.pts[i + 1];
    const f = Math.min(1, Math.max(0, (d - a.d) / r.step));
    o.lo = a.lo + (b.lo - a.lo) * f;
    o.la = a.la + (b.la - a.la) * f;
    o.n.lerpVectors(a.n, b.n, f).normalize();
    o.t.subVectors(b.n, a.n);
    return o;
  };
  /** 리플레이 시각 ms에 항적 위 거리. 서버처럼 두 보고 사이를 시각 비율로 잇는다 */
  function distAt(s: Lease, ms: number) {
    const T = s.times, W = s.route.wd, n = T.length;
    if (!n || ms <= T[0]) return 0;
    if (ms >= T[n - 1]) return W[n - 1];
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (T[mid] <= ms) lo = mid; else hi = mid - 1; }
    const span = T[lo + 1] - T[lo];
    return W[lo] + (span > 0 ? (W[lo + 1] - W[lo]) * ((ms - T[lo]) / span) : 0);
  }
  // 지나온 길은 테두리 있는 금색 띠, 남은 길은 보드게임 말판 같은 점
  const ribV = `attribute vec3 sd;attribute float side,dist;uniform float uHead,uW;varying float vD,vS;
void main(){vD=dist;vS=side;vec3 p=position+sd*side*uW;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`;
  const ribF = `uniform float uHead,uW;uniform vec3 uInk,uGold;varying float vD,vS;
void main(){float b=uHead-vD,e=abs(vS);
 if(b>=0.){if(b>520.)discard;float k=1.-b/520.,aa=fwidth(vS)*1.2;vec3 c=mix(uGold,uInk,smoothstep(.62-aa,.62+aa,e));gl_FragColor=vec4(c,(.35+.65*k)*(1.-smoothstep(1.-aa,1.,e)));}
 else{float wk=uW*6371.,cell=wk*4.2,x=mod(-b,cell)-cell*.5;float r=length(vec2(x/wk,vS)),aa=fwidth(r)*1.2;
  float a=1.-smoothstep(.78-aa,.78,r);if(a<.01)discard;gl_FragColor=vec4(mix(vec3(1.),uInk,smoothstep(.5-aa,.5+aa,r)),a);}
 #include <colorspace_fragment>
}`;
  function mkRibbon(r: Route) {
    const n = r.pts.length, pos = new Float32Array(n * 6), sd = new Float32Array(n * 6), side = new Float32Array(n * 2), dist = new Float32Array(n * 2), idx: number[] = [];
    const t = new V3(), s = new V3();
    for (let i = 0; i < n; i++) {
      const a = r.pts[Math.max(0, i - 1)].n, b = r.pts[Math.min(n - 1, i + 1)].n, p = r.pts[i].n;
      t.subVectors(b, a);
      s.crossVectors(p, t).normalize();
      for (let k = 0; k < 2; k++) {
        const j = i * 2 + k;
        pos.set([p.x * 1.0005, p.y * 1.0005, p.z * 1.0005], j * 3);
        sd.set([s.x, s.y, s.z], j * 3);
        side[j] = k ? 1 : -1;
        dist[j] = r.pts[i].d;
      }
      if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("sd", new THREE.BufferAttribute(sd, 3));
    g.setAttribute("side", new THREE.BufferAttribute(side, 1));
    g.setAttribute("dist", new THREE.BufferAttribute(dist, 1));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: ribV, fragmentShader: ribF,
      uniforms: { uHead: { value: 0 }, uW: { value: 0.003 }, uInk: { value: new Col(HEX.ink) }, uGold: { value: new Col(HEX.gold) } },
    }));
    m.frustumCulled = false;
    scene.add(m);
    return m;
  }

  // ---------- 배: 동글한 장난감 화물선 ----------
  const BOX = ["#FF8A80", "#FFD166", "#6EC6FF", "#7ED9A0", "#C3A6FF"], BOXG = ["#C9D3E3", "#E3DCCB", "#B8C6DA"];
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.42, -0.16); hullShape.lineTo(0.16, -0.16); hullShape.quadraticCurveTo(0.5, -0.15, 0.52, 0); hullShape.quadraticCurveTo(0.5, 0.15, 0.16, 0.16);
  hullShape.lineTo(-0.42, 0.16); hullShape.quadraticCurveTo(-0.5, 0.16, -0.5, 0.08); hullShape.lineTo(-0.5, -0.08); hullShape.quadraticCurveTo(-0.5, -0.16, -0.42, -0.16);
  function shipGeo(mine: boolean, seed: number) {
    const G: THREE.BufferGeometry[] = [];
    const ex = (d: number, col: string, y: number) => {
      const g = new THREE.ExtrudeGeometry(hullShape, { depth: d, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.025, bevelSegments: 2, curveSegments: 8 });
      g.rotateX(-Math.PI / 2);
      return part(g, col, 0, y, 0);
    };
    G.push(ex(0.05, "#FF6B5B", -0.06), ex(0.09, mine ? "#3B5FA8" : "#8EA0BD", 0));
    G.push(part(new THREE.BoxGeometry(0.72, 0.02, 0.28), "#FFF1D6", -0.04, 0.12, 0));
    for (let i = 0; i < 4; i++)
      for (let h = 0; h < (mine ? 2 : 1 + ((seed + i) % 2)); h++)
        G.push(part(new RoundedBoxGeometry(0.13, 0.09, 0.25, 2, 0.02), mine ? BOX[(i + h * 2 + seed) % 5] : BOXG[(i + h) % 3], -0.16 + i * 0.145, 0.18 + h * 0.095, 0));
    G.push(part(new RoundedBoxGeometry(0.17, 0.21, 0.27, 2, 0.035), "#FFFFFF", -0.37, 0.24, 0));
    G.push(part(new THREE.BoxGeometry(0.175, 0.04, 0.275), HEX.ink, -0.37, 0.29, 0));
    G.push(part(new THREE.CylinderGeometry(0.06, 0.07, 0.18, 12), mine ? HEX.ink : "#6C7A96", -0.38, 0.44, 0));
    G.push(part(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 5), HEX.ink, 0.38, 0.22, 0));
    G.push(part(new THREE.BoxGeometry(0.07, 0.045, 0.008), mine ? HEX.gold : "#FFFFFF", 0.415, 0.29, 0));
    return merge(G);
  }
  const shipMat = toon();
  const GGEO = [shipGeo(false, 0), shipGeo(false, 1)];
  const wakeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
    vertexShader: "varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `uniform float t;varying vec2 vU;void main(){float L=1.-vU.x,v=(vU.y-.5)*2.;float sp=.15+L*.85;
    vec2 c=vec2(fract(L*7.-t*1.2)-.5,(abs(v)-sp*.85)*2.);float bub=1.-smoothstep(.22,.3,length(c*vec2(1.,1.6)));
    float e=1.-smoothstep(0.,.12,abs(abs(v)-sp*.85));
    gl_FragColor=vec4(1.,1.,1.,max(e*.75,bub)*(1.-L)*(1.-L)*.9);}`,
  });
  const WGEO = new THREE.PlaneGeometry(2.2, 1.0).rotateX(-Math.PI / 2).translate(-1.5, 0.02, 0);
  const ringMat = new THREE.MeshBasicMaterial({ color: HEX.gold, transparent: true, depthWrite: false });
  function mkHull(geo: THREE.BufferGeometry) {
    const holder = new THREE.Group(), body = new THREE.Group();
    holder.add(body);
    body.add(new THREE.Mesh(geo, shipMat));
    holder.add(new THREE.Mesh(WGEO, wakeMat));
    scene.add(holder);
    return { holder, body, fwd: new V3() };
  }

  // 리스 선박은 서버 선박 목록과 항적을 받은 뒤 mkLease로 만든다(그 전에는 없다)
  const STO: Lease[] = [];
  function mkLease(st: ShipState, track: ShipTrackResponse): Lease {
    const sample = SHIP_SAMPLES[st.id] ?? null, seed = sample?.seed ?? STO.length;
    const hull = mkHull(shipGeo(true, seed));
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.073, 0.073, 0.05, 12),
      new THREE.MeshToonMaterial({ color: HEX.scrub, emissive: HEX.scrub, emissiveIntensity: 0.3, gradientMap: GM }),
    );
    band.position.set(-0.38, 0.46, 0);
    hull.body.add(band);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.74, 0.9, 48).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 0.02;
    ring.visible = false;
    hull.holder.add(ring);
    const s: Lease = {
      ...hull, id: st.id, st, sample, times: new Float64Array(0), route: mkRoute([[st.lon, st.lat]]), d: 0, seed, band, ring, h: mkHead(),
      rib: null as unknown as Lease["rib"], lab: null as unknown as Label, labHtml: "",
    };
    setTrack(s, track);
    place(s);
    return s;
  }
  /** 항적(시각·경로·금색 꼬리)을 넣거나 바꾼다. 서버 리플레이가 바뀌면 다시 부른다 */
  function setTrack(s: Lease, track: ShipTrackResponse) {
    const st = s.st;
    const pts = track.points.length ? track.points : [{ t: st.at, lon: st.lon, lat: st.lat, inEca: st.inEca }];
    s.route = mkRoute(pts.map((p): LonLat => [p.lon, p.lat]));
    s.times = Float64Array.from(pts, (p) => Date.parse(p.t));
    if (s.rib) { scene.remove(s.rib); s.rib.geometry.dispose(); s.rib.material.dispose(); }
    s.rib = mkRibbon(s.route);
    s.d = distAt(s, shipMs);
  }
  const GH: Ghost[] = GHOST_ROUTES.map((wp, i) => {
    const route = mkRoute(wp), d = route.L * ((i * 0.37) % 1);
    return { route, d, kn: 13 + (i % 4) * 2, seed: i, h: at(route, d, mkHead()), ...mkHull(GGEO[i % 2]) };
  });
  let SHIPS: Moving[] = [...GH];
  const isLease = (s: Moving): s is Lease => "st" in s;

  // ---------- 점(연기·불빛·고래 물줄기) ----------
  const ptV = `attribute float a,sz;attribute vec3 col;uniform float uScale;varying float va;varying vec3 vc;
void main(){va=a;vc=col;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=sz*uScale/max(-mv.z,.0005);gl_Position=projectionMatrix*mv;}`;
  const ptF = `varying float va;varying vec3 vc;void main(){float r=length(gl_PointCoord-.5);if(r>.5)discard;gl_FragColor=vec4(vc,va*(1.-smoothstep(.3,.5,r)));
#include <colorspace_fragment>
}`;
  function mkPoints(n: number, additive: boolean) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("a", new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("sz", new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("col", new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: ptV, fragmentShader: ptF, uniforms: { uScale: { value: 500 } },
    }));
    m.frustumCulled = false;
    scene.add(m);
    const attr = (k: string) => g.getAttribute(k) as THREE.BufferAttribute;
    return { m, pos: attr("position"), a: attr("a"), sz: attr("sz"), col: attr("col") };
  }
  // 리스 선박은 나중에 생기므로 MAX_LEASE척 자리를 미리 잡는다(빈 자리는 투명)
  const PUFF = 6, smoke = mkPoints(MAX_LEASE * PUFF + WH.length * 5, false);
  const glow = mkPoints((GH.length + MAX_LEASE) * 3, true);
  {
    const cs = [new Col("#FFF3C4"), new Col("#FF5A4A"), new Col("#5CFF8F")];
    for (let i = 0; i < GH.length + MAX_LEASE; i++) for (let j = 0; j < 3; j++) glow.col.setXYZ(i * 3 + j, cs[j].r, cs[j].g, cs[j].b);
  }
  const LOFF = [new V3(0.38, 0.33, 0), new V3(-0.37, 0.3, -0.15), new V3(-0.37, 0.3, 0.15)], _p = new V3();

  // ---------- 라벨 ----------
  const LBL = $("labels"), labels: Label[] = [];
  const addL = (html: string, cls: string, n: V3 | null, obj: Lease | null, pr: number) => {
    const e = document.createElement("div");
    e.className = "lb " + cls;
    e.innerHTML = html;
    LBL.appendChild(e);
    const l: Label = { e, n, obj, vis: true, ok: false, cls, dk: false, pr, w: 0, h: 0, x: 0, y: 0 };
    labels.push(l);
    return l;
  };
  for (const [nm, lo, la, c, pr] of PORTS) {
    const l = addL(`<span>${esc(nm)}</span><i></i>`, "port " + c, ll2v(lo, la), null, pr);
    l.port = [lo, la, c ? 0.2 : 0.3];
    l.e.onclick = () => { follow = null; updShip(); focusTo(ll2v(lo, la), c ? 0.2 : 0.3); };
  }

  // ---------- 패널 ----------
  function sprite(seed: number) {
    const S = 3, c = document.createElement("canvas");
    c.width = 60 * S; c.height = 40 * S;
    const g = ctx2d(c);
    g.scale(S, S); g.lineJoin = "round"; g.lineWidth = 1.4; g.strokeStyle = HEX.ink;
    g.fillStyle = "#8FD3F0"; g.beginPath(); g.moveTo(0, 31);
    for (let x = 0; x <= 60; x += 6) g.quadraticCurveTo(x + 3, 29, x + 6, 31);
    g.lineTo(60, 40); g.lineTo(0, 40); g.fill();
    for (let i = 0; i < 4; i++) for (let h = 0; h < 2; h++) { g.fillStyle = BOX[(i + h * 2 + seed) % 5]; g.beginPath(); g.roundRect(20 + i * 7.2, 21 - (h + 1) * 5.6, 6.6, 5.2, 1.5); g.fill(); g.stroke(); }
    g.fillStyle = "#fff"; g.beginPath(); g.roundRect(7, 10, 10, 11, 2.5); g.fill(); g.stroke(); g.fillStyle = HEX.ink; g.fillRect(7.5, 13, 9, 2.2);
    g.fillStyle = HEX.ink; g.beginPath(); g.roundRect(9, 2, 6, 8, 1.5); g.fill(); g.fillStyle = HEX.scrub; g.fillRect(9, 4.4, 6, 2.4);
    const hull = new Path2D("M4 21 L50 21 Q57 21 57 25 Q55 33 46 33 L11 33 Q5 33 4 27 Z");
    g.fillStyle = "#3B5FA8"; g.fill(hull); g.save(); g.clip(hull); g.fillStyle = "#FF6B5B"; g.fillRect(0, 29, 60, 5); g.restore(); g.stroke(hull);
    return c;
  }
  const SPR = new Map<string, HTMLCanvasElement>();
  const portrait = (c: HTMLCanvasElement, id: string) => {
    const s = STO.find((x) => x.id === id);
    if (!s) return;
    let spr = SPR.get(id);
    if (!spr) { spr = sprite(s.seed); SPR.set(id, spr); }
    const d = Math.min(devicePixelRatio || 1, 2);
    c.width = 58 * d; c.height = 40 * d;
    const g = ctx2d(c);
    g.scale(d, d);
    g.drawImage(spr, -1, 0, 60, 40);
  };
  let sel: Lease | null = null, follow: Moving | null = null;
  /** 아직 사람이 배를 고르지 않았으면 서버 배가 도착할 때 첫 배(id 순)를 고른다 */
  let autoSel = true;
  const fleetList = $("fleetList"), shipEl = $("ship");
  // 서버 연결: idle(처음 붙는 중) · on · off(닿지 않음) · nodata(서버는 있는데 리플레이를 못 읽음)
  let net: "idle" | "on" | "off" | "nodata" = "idle";
  const NET_TXT = {
    idle: "서버에 연결하는 중…",
    off: "서버에 연결할 수 없어요. 다시 연결하는 중이에요.",
    nodata: "선박 위치를 읽지 못했어요. 다시 연결하는 중이에요.",
  };
  function renderFleet() {
    const note = net === "on" && STO.length ? "" : `<div class="net ${net === "idle" || net === "on" ? "" : "bad"}" role="status">${net === "on" ? NET_TXT.idle : NET_TXT[net]}</div>`;
    fleetList.innerHTML = note + STO.map((s) => {
      const st = s.st, b = covBadge(st), mark = fleetMark(holdings, s.id);
      return `<button class="sc ${s === sel ? "on" : ""}" data-id="${esc(s.id)}" aria-pressed="${s === sel}"><canvas class="pt" data-pt="${esc(s.id)}" aria-hidden="true"></canvas><span class="bd"><b>${esc(st.name)}</b>${mark ? ` <span class="hold" data-testid="fleet-hold">${esc(mark)}</span>` : ""}<span class="r"><span class="rt">${esc(st.from)} → ${esc(st.to)}</span><span class="pill" style="background:${b.color}">${b.card}</span></span><span class="r"><span>${st.inEca ? "ECA 안 · 스크러버 쉬는 중" : "공해 · 스크러버 가동"}</span><span>${esc(st.code)}</span></span></span></button>`;
    }).join("");
    fleetList.querySelectorAll<HTMLCanvasElement>("canvas").forEach((c) => portrait(c, c.dataset.pt ?? ""));
  }
  const arcPath = (a0: number, a1: number, r: number) => {
    const p = (a: number) => [100 + r * Math.cos(a), 100 - r * Math.sin(a)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  };
  const ang = (v: number) => Math.PI - (Math.min(v, 3) / 3) * Math.PI;
  let KK: Record<string, HTMLElement> = {};
  function renderShip() {
    const s = sel;
    shipEl.hidden = !s;
    if (!s) { shipEl.replaceChildren(); KK = {}; return; }
    const st = s.st, x = s.sample, v = st.coverage, g = 0.07, badge = covBadge(st);
    // 내 보유 칸과 청약 단추: 데모는 샘플, 체인은 지갑의 실제 보유(샘플 숫자를 섞지 않는다)
    const ph = shipHolding(holdings, { mapId: s.id, code: st.code }, x), m = ph.mine;
    const ticks = [0, 1, 2, 3].map((n) => {
      const a = ang(n), c = Math.cos(a), si = Math.sin(a);
      return `<text x="${(100 + 106 * c).toFixed(1)}" y="${(106 - 106 * si).toFixed(1)}" font-size="17" text-anchor="middle" fill="#6A7290">${n}</text>`;
    }).join("");
    const a = ang(v);
    shipEl.innerHTML = `<div class="shh"><canvas class="pt" data-pt="${esc(s.id)}" aria-hidden="true"></canvas><div><h2>${esc(st.name)}</h2><div class="sub">${esc(st.imo)} · ${esc(st.code)}</div></div><button class="x" id="shipX" aria-label="닫기">×</button></div>
  <div class="sub" data-k="pos"></div><div class="prog"><i data-k="bar"></i></div><div class="sub" data-k="rest"></div>
  <div class="gauge"><svg viewBox="-14 -8 228 122" aria-hidden="true">
    <path d="${arcPath(Math.PI, 0, 80)}" stroke="#2E3A59" stroke-width="27" fill="none" stroke-linecap="round"/>
    <path d="${arcPath(Math.PI - g, (2 * Math.PI) / 3 + g, 80)}" stroke="#F0544F" stroke-width="19" fill="none" stroke-linecap="round"/><path d="${arcPath((2 * Math.PI) / 3 - g, Math.PI / 3 + g, 80)}" stroke="#FF9F1C" stroke-width="19" fill="none" stroke-linecap="round"/><path d="${arcPath(Math.PI / 3 - g, g, 80)}" stroke="#22B07D" stroke-width="19" fill="none" stroke-linecap="round"/>${ticks}
    <line x1="100" y1="100" x2="${(100 + 60 * Math.cos(a)).toFixed(1)}" y2="${(100 - 60 * Math.sin(a)).toFixed(1)}" stroke="#2E3A59" stroke-width="8" stroke-linecap="round"/>
    <circle cx="100" cy="100" r="12" fill="#FFC93C" stroke="#2E3A59" stroke-width="4"/></svg>
    <div><div class="v" style="color:${badge.color}">${badge.panel}</div><div class="l">스크러버 경제성 · 오늘</div>${x ? `<div class="l">30일 평균 <b>${fmtCov(x.avg)}</b></div>` : ""}</div></div>
  <div class="st ${st.inEca ? "off" : "run"}">${st.inEca ? "■ ECA 안 — 스크러버 쉬는 중, 저유황유 사용" : "● 공해 — 스크러버 가동, 고유황유 사용"}</div>
  ${x ? `<div class="hide-m"><dl><dt>연료 소모</dt><dd>${x.fuel} t/일</dd><dt>유종 가격차</dt><dd>$${x.spread}/t</dd><dt>일 리스료</dt><dd>$${x.lease}</dd></dl></div>` : ""}
  ${m ? `<div class="mine" data-testid="ship-hold" tabindex="-1"><div class="sub">${esc(m.sub)}</div>${m.big ? `<div class="big">${esc(m.big)}</div>` : ""}${m.lines.map((l) => `<div>${esc(l)}</div>`).join("")}${m.note ? `<p>${esc(m.note)}</p>` : ""}${m.connect ? `<button class="btn" id="conn">지갑 연결</button>` : ""}</div>` : ""}
  <button class="btn" id="see"></button>
  ${ph.subscribe ? `<button class="btn pri" id="sub">${esc(ph.subscribe)}</button>` : ""}`;
    KK = {};
    shipEl.querySelectorAll<HTMLElement>("[data-k]").forEach((e) => (KK[e.dataset.k ?? ""] = e));
    const pc = shipEl.querySelector("canvas");
    if (pc) portrait(pc, s.id);
    updShip();
  }
  function updShip() {
    const s = sel;
    if (!s || !KK.pos) return;
    const st = s.st, pct = s.route.L > 0 ? (s.d / s.route.L) * 100 : 100, left = Math.max(0, s.route.L - s.d);
    // 도착 시각은 항적의 마지막 보고 시각(리플레이 시계 기준)
    const eta = Math.max(0, (s.times[s.times.length - 1] - shipMs) / 3600e3);
    KK.pos.textContent = `${st.from} → ${st.to} · ${st.sogKn ?? "—"} kn`;
    KK.bar.style.width = pct.toFixed(1) + "%";
    KK.rest.textContent = st.arrived || eta <= 0
      ? `항로 100% · ${st.to} 도착`
      : `항로 ${pct.toFixed(0)}% · 남은 거리 ${Math.round(left).toLocaleString()} km · 도착까지 약 ${Math.round(eta)}시간`;
    const b = shipEl.querySelector<HTMLButtonElement>("#see");
    if (b) { const on = follow === s; b.textContent = on ? "이 배를 따라가는 중" : "이 배로 초점 맞추기"; b.disabled = on; }
  }
  let tt: number | undefined;
  function toast(h: string) {
    const t = $("toast");
    t.innerHTML = h;
    t.classList.add("on");
    cancel(tt);
    tt = later(() => t.classList.remove("on"), 4200);
  }
  // 리플레이 시계(UTC ms). 서버에 붙으면 서버 시계·배속을 따르고, 메시지 사이는 화면이 같은 배속으로 이어 간다.
  // 서버가 없으면 해만 돌도록 화면 혼자 간다(처음 시각은 ?t=시(KST), 기본 9시).
  let simMs = Date.UTC(2026, 11, 15, 0, 0) - 9 * 3600e3 + (Q.has("t") ? Number(Q.get("t")) || 0 : 9) * 3600e3;
  let localRate = 600, paused = false;
  /** 일시정지 동안 온 서버 선박 상태. 멈춘 배와 패널·알림이 어긋나지 않게 풀 때 넣는다 */
  let heldShips: ShipState[] | null = null;
  /** 배 위치를 마지막으로 서버 시계에 맞춘 시각. 끊기면 여기서 멈춘다(도착 예상 시간도) */
  let shipMs = simMs;
  /** 서버가 마지막으로 알려 준 리플레이 시각과 그때의 performance.now(), 배속 */
  let srv: { ms: number; at: number; rate: number } | null = null;
  const DOW = "일월화수목금토";
  const kst = () => new Date(simMs + 9 * 3600e3);
  function clockStr(short = false) {
    const d = kst(), hh = String(d.getUTCHours()).padStart(2, "0"), mm = String(d.getUTCMinutes()).padStart(2, "0");
    return short ? `${hh}:${mm}` : `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${DOW[d.getUTCDay()]}) ${hh}:${mm}`;
  }
  const tickTxt = $("tickTxt");
  const log = (t: string) => { tickTxt.textContent = `${clockStr(true)} · ${t}`; };

  // ---------- 카메라: 확대·축소와 초점만 ----------
  const ALT_MIN = 0.1, ALT_MAX = 3.4;
  const camN = ll2v(124, 26), HOME_N = ll2v(121, 24), HOME_ALT = 1.05;
  let camAlt = 3.2, tAlt = 3.2;
  let fly: { n0: V3; n1: V3; a0: number; a1: number; t: number; dur: number; hop: number } | null = null;
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), _q = new THREE.Quaternion(), _q1 = new THREE.Quaternion();
  function focusTo(n: V3, alt?: number, dur = 1.8) {
    const a = camN.angleTo(n);
    fly = { n0: camN.clone(), n1: n.clone().normalize(), a0: camAlt, a1: alt ?? tAlt, t: 0, dur: dur * (a < 0.02 ? 0.6 : 1), hop: a > 0.12 ? Math.min(1.4, a * 0.9) : 0 };
  }
  const HOME = () => { follow = null; updShip(); focusTo(HOME_N, HOME_ALT, 2); };
  const zoomBy = (f: number) => { fly = null; tAlt = Math.min(ALT_MAX, Math.max(ALT_MIN, tAlt * f)); };
  function select(s: Lease | null, go = false) {
    sel = s;
    STO.forEach((x) => { x.ring.visible = x === s; x.lab.e.classList.toggle("on", x === s); });
    renderFleet();
    renderShip();
    if (go && s) { shipEl.classList.remove("mc"); follow = s; focusTo(s.h.n, Math.min(tAlt, 0.2)); updShip(); }
  }
  $("zin").onclick = () => zoomBy(0.6);
  $("zout").onclick = () => zoomBy(1.65);
  $("zhome").onclick = HOME;
  fleetList.onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>(".sc");
    const s = b && STO.find((x) => x.id === b.dataset.id);
    if (s) { autoSel = false; select(s, true); }
  };
  shipEl.onclick = (e) => {
    const id = (e.target as Element).id;
    if (id === "see" && sel) { follow = sel; focusTo(sel.h.n, Math.min(tAlt, 0.2)); updShip(); }
    if (id === "shipX") shipEl.classList.add("mc");
  };
  const spd = $("spd");
  /** 지금 화면이 도는 배속(일시정지면 0) */
  const curRate = () => (paused ? 0 : srv ? srv.rate : localRate);
  // 배속을 바꿀 수 없으면(배포 빌드, 서버가 401·403) 배속 단추는 지금 속도 표시만 남기고, ❚❚ 단추가 멈춤·재생을 오간다
  let rateLocked = !REPLAY_CONTROLS;
  const pauseBtn = spd.querySelector<HTMLElement>('[data-r="0"]')!;
  function hlRate() {
    const r = curRate(), shown = srv ? srv.rate : localRate;
    spd.classList.toggle("locked", rateLocked);
    for (const x of Array.from(spd.children) as HTMLElement[]) {
      const v = Number(x.dataset.r);
      x.classList.toggle("on", v === r && !(rateLocked && v));
      x.classList.toggle("cur", rateLocked && v === shown);
      if (v) x.toggleAttribute("disabled", rateLocked);
    }
    pauseBtn.textContent = rateLocked && paused ? "▶" : "❚❚";
    pauseBtn.setAttribute("aria-label", rateLocked && paused ? "재생" : "일시정지");
  }
  function lockRate() {
    if (rateLocked) return;
    rateLocked = true;
    log("재생 속도는 발표자만 바꿀 수 있어요 · 일시정지만 쓸 수 있어요");
    hlRate();
  }
  // 일시정지는 이 화면만 멈춘다(서버 리플레이는 계속 돈다). 배속은 서버 리플레이를 바꾸므로 POST /api/replay로 부탁하고,
  // 서버가 거절하면(토큰 없음·다른 기계) 알림 없이 배속 단추를 끈다.
  let rateReq: AbortController | null = null;
  function resume() {
    if (!paused) return;
    paused = false;
    hlRate();
    const h = heldShips;
    heldShips = null;
    if (h) onShips(h);
  }
  function setRate(r: number) {
    if (!r) { if (paused) resume(); else { paused = true; hlRate(); } return; }
    resume();
    if (rateLocked) return;
    if (net !== "on" || !srv) { localRate = r; hlRate(); return; }
    if (srv.rate === r) { hlRate(); return; }
    rateReq?.abort();
    const ac = (rateReq = new AbortController());
    const body: ReplayControlRequest = { speed: r };
    fetch(apiUrl("/replay"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ac.signal })
      .then(async (res) => {
        if (disposed || ac.signal.aborted) return;
        if (res.status === 401 || res.status === 403) { lockRate(); return; }
        if (!res.ok) { toast("<b>재생 속도</b>를 바꾸지 못했어요. 잠시 뒤 다시 눌러 주세요."); return; }
        syncClock((await res.json()) as ReplayStatus);
      })
      .catch(() => { if (!ac.signal.aborted && !disposed) toast("<b>재생 속도</b>를 바꾸지 못했어요. 서버 연결을 확인해 주세요."); })
      .finally(() => { if (rateReq === ac) rateReq = null; hlRate(); });
  }
  spd.onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>("button");
    if (b) setRate(Number(b.dataset.r));
  };
  $<HTMLInputElement>("ghosts").onchange = (e) => {
    const on = (e.target as HTMLInputElement).checked;
    GH.forEach((g) => (g.holder.visible = on));
  };
  // 누르기·휠·두 손가락
  const _v = new V3(), ray = new THREE.Raycaster();
  function shipAt(cx: number, cy: number) {
    let best: Moving | null = null, bd = 38;
    const C = camera.position;
    for (const s of SHIPS) {
      if (!s.holder.visible) continue;
      const p = s.holder.position;
      if (p.dot(C) < 1) continue;
      _v.copy(p).project(camera);
      const x = ((_v.x + 1) / 2) * innerWidth, y = ((1 - _v.y) / 2) * innerHeight, d = Math.hypot(x - cx, y - cy);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  function earthAt(cx: number, cy: number) {
    ray.setFromCamera(new THREE.Vector2((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1), camera);
    const o = ray.ray.origin, d = ray.ray.direction, b = o.dot(d), c = o.lengthSq() - 1, h = b * b - c;
    if (h < 0) return null;
    return o.clone().addScaledVector(d, -b - Math.sqrt(h));
  }
  const ptrs = new Map<number, [number, number]>();
  let down: [number, number] | null = null, pinch = 0;
  const cv = renderer.domElement;
  listen(cv, "pointerdown", (e) => {
    cv.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 1) down = [e.clientX, e.clientY];
    else { down = null; const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
  });
  let hovN = 0;
  listen(cv, "pointermove", (e) => {
    if (ptrs.has(e.pointerId)) {
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch > 0) zoomBy(pinch / d);
        pinch = d;
      }
    } else if (e.pointerType === "mouse" && hovN++ % 3 === 0) stage.classList.toggle("hov", !!shipAt(e.clientX, e.clientY));
  });
  const up = (e: PointerEvent) => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = 0;
    if (e.type !== "pointerup" || !down) return;
    const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]);
    down = null;
    if (moved > 8) return;
    const s = shipAt(e.clientX, e.clientY);
    if (s) {
      if (isLease(s)) { autoSel = false; select(s, true); }
      else { follow = s; focusTo(s.h.n, Math.min(tAlt, 0.22)); updShip(); }
      return;
    }
    const p = earthAt(e.clientX, e.clientY);
    if (p) { follow = null; updShip(); focusTo(p, Math.min(tAlt, Math.max(ALT_MIN, tAlt * 0.75)), 1.2); }
  };
  listen(cv, "pointerup", up);
  listen(cv, "pointercancel", up);
  listen(window, "wheel", (e) => {
    if ((e.target as Element).closest?.(".fp")) return;
    e.preventDefault();
    zoomBy(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
  }, { passive: false });
  listen(window, "keydown", (e) => {
    if (e.target instanceof Element && e.target.closest("input,button,a,textarea")) return;
    const k = e.key;
    if (k === " ") { e.preventDefault(); if (paused) resume(); else setRate(0); }
    else if (k === "1") setRate(60);
    else if (k === "2") setRate(600);
    else if (k === "3") setRate(3600);
    else if (k === "+" || k === "=") zoomBy(0.6);
    else if (k === "-") zoomBy(1.65);
    else if (k === "0") HOME();
    else if (k === "Escape") tour(-1);
  });

  // ---------- 해 ----------
  function sunAt() {
    const d = new Date(simMs), h =d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
    const doy = (d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
    const dec = -23.44 * Math.cos(((2 * Math.PI) / 365) * (doy + 10));
    ll2v((12 - h) * 15, dec, 1, sunD);
  }

  // ---------- 투어 ----------
  const TOUR_GO: (() => void)[] = [
    () => { follow = null; focusTo(ll2v(124, 27), 1.5, 2.2); },
    () => { follow = null; focusTo(ll2v(129.05, 34.9), 0.2, 2.2); },
    () => tourShip(0),
    () => { follow = null; focusTo(ll2v(122, 30.8), 0.3, 2.2); },
    () => tourShip(1),
    HOME,
  ];
  // 서버 배가 아직 없으면 그 배 대신 동아시아를 비춘다
  function tourShip(i: number) {
    const s = STO[i];
    if (!s) { follow = null; focusTo(ll2v(124, 27), 1.2, 2.2); return; }
    autoSel = false;
    select(s);
    follow = s;
    focusTo(s.h.n, 0.2, 2.2);
  }
  let ti = -1, tauto: number | undefined;
  const cap = $("cap");
  function tour(i: number) {
    cancel(tauto);
    ti = i;
    if (i >= TOUR_TEXT.length || i < 0) { cap.classList.remove("on"); ti = -1; return; }
    const s = TOUR_TEXT[i];
    $("capH").textContent = s.h;
    $("capP").textContent = s.p;
    $("capD").innerHTML = TOUR_TEXT.map((_, j) => `<i class="${j === i ? "on" : ""}"></i>`).join("");
    $("capN").textContent = i === TOUR_TEXT.length - 1 ? "시작하기" : "다음";
    cap.classList.add("on");
    TOUR_GO[i]();
    tauto = later(() => tour(i + 1), 9000);
  }
  $("capN").onclick = () => tour(ti + 1);
  $("capX").onclick = () => tour(-1);
  $("tourBtn").onclick = () => tour(0);

  // ---------- 돌리기 ----------
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setPixelRatio(DPR);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    lineMats.forEach((m) => m.resolution.set(w, h));
    const us = (h * DPR) / (2 * Math.tan((camera.fov * D2R) / 2));
    (smoke.m.material as THREE.ShaderMaterial).uniforms.uScale.value = us;
    (glow.m.material as THREE.ShaderMaterial).uniforms.uScale.value = us;
    stars.material.uniforms.dpr.value = DPR;
  }
  listen(window, "resize", resize);
  resize();
  const fpsEl = $("fps"), simT = $("simT");
  const showFps = Q.has("fps");
  if (showFps) fpsEl.hidden = false;
  const clock = new THREE.Clock();
  let vOff = 0, uiT = 0, fpsN = 0, fpsT = 0, perfN = 0, perfAcc = 0, perfDone = false, cloudRot = 0;
  const north = new V3(), dir = new V3(), upv = new V3(), tgt = new V3(), fw = new V3(), rt = new V3(), M = new THREE.Matrix4(), CM = new THREE.Matrix4(), cq = new THREE.Quaternion(), cd = new V3(), cs = new V3();
  /** 배를 항로 거리 s.d 자리에 놓고 뱃머리를 진행 방향으로 천천히 돌린다 */
  function place(s: Moving) {
    const h = at(s.route, s.d, s.h), n = h.n;
    fw.copy(h.t).addScaledVector(n, -h.t.dot(n));
    // 제자리 항적(정박·점 하나)은 진행 방향이 없다. 지금 뱃머리, 없으면 북쪽을 본다
    if (fw.lengthSq() < 1e-14) {
      fw.copy(s.fwd.lengthSq() > 0.5 ? s.fwd : Y).addScaledVector(n, -fw.dot(n));
      if (fw.lengthSq() < 1e-14) fw.copy(X).addScaledVector(n, -n.x);
    }
    fw.normalize();
    if (s.fwd.lengthSq() < 0.5) s.fwd.copy(fw);
    else s.fwd.lerp(fw, 0.08).addScaledVector(n, -s.fwd.dot(n)).normalize();
    rt.crossVectors(s.fwd, n);
    M.makeBasis(s.fwd, n, rt);
    s.holder.quaternion.setFromRotationMatrix(M);
    s.holder.position.copy(n).multiplyScalar(1.0002);
  }
  const dark = (n: V3) => sstep(-n.dot(sunD), -0.02, 0.14);
  const placed: [number, number, number, number][] = [];
  let raf = 0;
  function tick() {
    if (disposed) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(clock.getDelta(), 0.1), T = clock.elapsedTime, rate = curRate(), dSim = dt * rate;
    // 서버 시계를 따라가되, 메시지마다 튀지 않게 어긋남을 조금씩 줄인다. 크게 어긋나면(처음부터 다시 등) 바로 맞춘다
    if (srv && !paused) {
      const pred = srv.ms + (performance.now() - srv.at) * srv.rate, err = pred - simMs;
      if (Math.abs(err) > Math.max(1800e3, srv.rate * 2000)) simMs = pred;
      else simMs += dSim * 1000 + err * Math.min(1, dt * 3);
    } else simMs += dSim * 1000;
    sunAt();
    sun.position.copy(sunD).multiplyScalar(10);
    wakeMat.uniforms.t.value = T;
    stars.material.uniforms.t.value = T;
    // 카메라
    if (fly) {
      fly.t += dt / fly.dur;
      const e = ease(Math.min(1, fly.t)), n1 = follow ? follow.h.n : fly.n1;
      _q.setFromUnitVectors(fly.n0, n1);
      _q1.identity().slerp(_q, e);
      camN.copy(fly.n0).applyQuaternion(_q1).normalize();
      camAlt = fly.a0 + (fly.a1 - fly.a0) * e + Math.sin(Math.PI * e) * fly.hop;
      tAlt = camAlt;
      if (fly.t >= 1) { tAlt = camAlt = fly.a1; fly = null; }
    } else {
      if (follow) camN.lerp(follow.h.n, 1 - Math.exp(-dt * 5)).normalize();
      camAlt += (tAlt - camAlt) * (1 - Math.exp(-dt * 9));
    }
    const tilt = (1 - sstep(camAlt, 0.1, 0.6)) * 0.5;
    north.copy(Y).addScaledVector(camN, -camN.y).normalize();
    dir.copy(camN).multiplyScalar(Math.cos(tilt)).addScaledVector(north, -Math.sin(tilt));
    upv.copy(camN).multiplyScalar(Math.sin(tilt)).addScaledVector(north, Math.cos(tilt));
    tgt.copy(camN);
    camera.position.copy(tgt).addScaledVector(dir, camAlt);
    camera.up.copy(upv);
    camera.lookAt(tgt);
    // 휴대폰에서 아래 패널이 열려 있으면 지구를 위로 올려 배가 가리지 않게 한다
    const wantOff = innerWidth <= 760 && !shipEl.classList.contains("mc") ? innerHeight * 0.2 : 0;
    vOff += (wantOff - vOff) * Math.min(1, dt * 6);
    camera.setViewOffset(innerWidth, innerHeight, 0, vOff, innerWidth, innerHeight);
    camera.near = Math.max(0.002, camAlt * 0.05);
    camera.far = 200;
    camera.updateProjectionMatrix();
    earthU.alt.value = camAlt;
    earthU.t.value = RM ? 0 : T;
    const sc = 0.024 * Math.pow(camAlt, 0.45);
    for (const g of GH) {
      g.d += (g.kn * 1.852 * dSim) / 3600;
      if (g.d >= g.route.L) g.d = 0;
      place(g);
      g.holder.scale.setScalar(sc * 0.75);
      if (!RM) g.body.rotation.x = Math.sin(T * 1.3 + g.kn) * 0.07;
    }
    if (net === "on") shipMs = simMs;
    for (const s of STO) {
      // 서버와 끊기면 마지막 위치에 세워 둔다(ECA 판정이 서버 몫이라 혼자 앞서 가지 않는다)
      if (net === "on") s.d = distAt(s, shipMs);
      place(s);
      s.holder.scale.setScalar(sc);
      if (!RM) {
        s.body.rotation.x = Math.sin(T * 1.6 + s.seed) * 0.08;
        s.body.rotation.z = Math.sin(T * 1.1 + s.seed) * 0.04;
        s.body.position.y = Math.sin(T * 2.2 + s.seed) * 0.02;
      }
      s.band.material.emissiveIntensity = s.st.inEca ? 0 : 0.35 + 0.25 * Math.sin(T * 4);
      const u = s.rib.material.uniforms;
      u.uHead.value = s.d;
      u.uW.value = camAlt * 0.0034;
    }
    ringMat.opacity = 0.55 + 0.35 * Math.sin(T * 3);
    // 구름: 천천히 돌고, 초점 근처·가까이 보기에선 작아져 비킨다
    if (!RM) cloudRot += dt * 0.012;
    cq.setFromAxisAngle(cloudAxis, cloudRot);
    const zv = sstep(camAlt, 0.45, 0.95);
    CLOUDS.forEach((c, i) => {
      cd.copy(c.n).applyQuaternion(cq);
      const k = sstep(cd.dot(camN), 0.9, 0.985), tv = c.s * zv * (1 - k);
      c.v += (tv - c.v) * Math.min(1, dt * 4);
      basisAt(cd, c.a, CM).scale(cs.setScalar(Math.max(c.v, 1e-5))).setPosition(cd.multiplyScalar(1.05 + (i % 3) * 0.006));
      clouds.setMatrixAt(i, CM);
    });
    clouds.instanceMatrix.needsUpdate = true;
    // 고래: 떠올랐다 잠겼다, 꼭대기에서 물줄기
    WH.forEach((w, i) => {
      const p = RM ? 1.2 : T * 0.55 + w.ph, s = Math.sin(p);
      w.holder.scale.setScalar(sc * 1.15);
      w.body.position.y = s * 0.32 - 0.2;
      w.body.rotation.z = Math.cos(p) * 0.3;
      for (let j = 0; j < 5; j++) {
        const n = MAX_LEASE * PUFF + i * 5 + j, k = ((RM ? 0 : T * 1.4) + j / 5) % 1, on = s > 0.75 ? 1 : 0;
        _p.set(0.25 + (j - 2) * 0.04 * k, 0.3 + k * 0.9, (j % 2 ? 1 : -1) * k * 0.12).applyMatrix4(w.body.matrixWorld);
        smoke.pos.setXYZ(n, _p.x, _p.y, _p.z);
        smoke.a.setX(n, on * (1 - k) * 0.9);
        smoke.sz.setX(n, (0.08 + k * 0.16) * sc);
      }
    });
    STO.forEach((s, si) => {
      for (let i = 0; i < PUFF; i++) {
        const k = ((RM ? 0 : T * 0.5) + i / PUFF) % 1, j = si * PUFF + i;
        _p.set(-0.4 - k * 0.5, 0.55 + k * 0.5, Math.sin(k * 6 + s.seed) * 0.04).applyMatrix4(s.body.matrixWorld);
        smoke.pos.setXYZ(j, _p.x, _p.y, _p.z);
        smoke.a.setX(j, s.st.inEca ? 0 : 0.85 * (1 - k) * (1 - dark(s.h.n) * 0.5));
        smoke.sz.setX(j, (0.12 + k * 0.3) * sc);
      }
    });
    smoke.pos.needsUpdate = smoke.a.needsUpdate = smoke.sz.needsUpdate = true;
    SHIPS.forEach((s, si) => {
      const dk = s.holder.visible ? dark(s.h.n) : 0, mine = isLease(s);
      for (let j = 0; j < 3; j++) {
        const n = si * 3 + j;
        _p.copy(LOFF[j]).applyMatrix4(s.body.matrixWorld);
        glow.pos.setXYZ(n, _p.x, _p.y, _p.z);
        glow.a.setX(n, dk * (j ? 0.8 : 1));
        glow.sz.setX(n, (j ? 0.14 : 0.22) * sc * (mine ? 1 : 0.75));
      }
    });
    glow.pos.needsUpdate = glow.a.needsUpdate = glow.sz.needsUpdate = true;
    renderer.render(scene, camera);
    // 라벨: 화면에 보이는 것만, 겹치면 중요한 것부터 남긴다
    const W = innerWidth, H = innerHeight, C = camera.position, cand: Label[] = [];
    for (const l of labels) {
      let n: V3;
      if (l.obj) {
        if (!l.obj.holder.visible) { l.ok = false; continue; }
        n = l.obj.holder.position;
        _v.copy(n).addScaledVector(camera.up, sc * 0.7);
      } else if (l.n) { n = l.n; _v.copy(n); } else continue;
      let ok = n.dot(C) > 1.02;
      if (ok && l.cls === "zone") ok = camAlt < 0.9;
      if (ok && l.pr === 4) ok = camAlt < 0.75;
      if (ok) { _v.project(camera); ok = _v.z < 1 && Math.abs(_v.x) < 1.1 && Math.abs(_v.y) < 1.1; }
      l.ok = ok;
      if (!ok) continue;
      l.x = ((_v.x + 1) / 2) * W;
      l.y = ((1 - _v.y) / 2) * H;
      cand.push(l);
      if (l.port) { const dk = dark(n) > 0.5; if (dk !== l.dk) { l.dk = dk; l.e.classList.toggle("dk", dk); } }
    }
    cand.sort((a, b) => a.pr - b.pr);
    placed.length = 0;
    for (const l of cand) {
      const w = l.w || 70, h = l.h || 24, x0 = l.x - w / 2, y0 = l.cls === "zone" ? l.y - h / 2 : l.obj ? l.y - h * 1.5 : l.y - h;
      if (!l.obj && placed.some((r) => x0 < r[2] && x0 + w > r[0] && y0 < r[3] && y0 + h > r[1])) l.ok = false;
      else {
        placed.push([x0 - 4, y0 - 3, x0 + w + 4, y0 + h + 3]);
        l.e.style.transform = `translate(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px) translate(-50%,${l.cls === "zone" ? "-50%" : l.obj ? "-150%" : "-100%"})`;
      }
    }
    for (const l of labels) {
      if (l.ok !== l.vis) { l.e.style.display = l.ok ? "" : "none"; l.vis = l.ok; }
      if (l.ok && !l.w) { l.w = l.e.offsetWidth; l.h = l.e.offsetHeight; }
    }
    if ((uiT += dt) > 0.25) {
      uiT = 0;
      simT.textContent = clockStr();
      updShip();
    }
    // 처음 몇 초가 느리면 해상도를 낮춘다
    if (!perfDone && T > 4) {
      perfAcc += dt;
      perfN++;
      if (perfN === 120) { perfDone = true; if (perfAcc / perfN > 1 / 42 && DPR > 1) { DPR = 1; resize(); } }
    }
    if (showFps) {
      fpsN++;
      const now = performance.now();
      if (now - fpsT > 500) { fpsEl.textContent = `${Math.round((fpsN * 1000) / (now - fpsT))} fps · ${renderer.info.render.calls} draw · 나무 ${treeN}`; fpsN = 0; fpsT = now; }
    }
  }

  // ---------- 서버: 구역(REST 한 번) · 선박(WS) · 항적(REST, 배마다 한 번) ----------
  const ac = new AbortController();
  const lastSt = new Map<string, ShipState>(), loading = new Set<string>(), trackFail = new Map<string, number>();
  let ws: WebSocket | null = null, wsTry = 0, lastSrvMs = -Infinity, replaySpan = "";

  function syncClock(r: ReplayStatus) {
    const ms = Date.parse(r.now);
    if (!Number.isFinite(ms)) return;
    if (ms < lastSrvMs - 60e3) log("항해를 처음부터 다시 보여 줘요");
    // 서버가 다른 녹화본으로 다시 떴으면(처음·끝이 바뀜) 항적을 다시 받는다
    const span = `${r.start}|${r.end}`;
    if (replaySpan && span !== replaySpan) for (const s of STO) refreshTrack(s);
    replaySpan = span;
    lastSrvMs = ms;
    // 처음 붙을 때는 화면 시계를 서버 시각으로 바로 맞춘다(일지 시각·해가 화면 혼자 가던 시각에 머물지 않게)
    if (!srv) simMs = ms;
    srv = { ms, at: performance.now(), rate: r.ended ? 0 : r.speed };
    hlRate();
  }
  /** 서버 상태를 배에 넣고, 바뀐 것을 알린다. 패널을 다시 그려야 하면 true */
  function applyState(s: Lease, st: ShipState, first: boolean) {
    const prev = s.st;
    s.st = st;
    if (!first && prev.inEca !== st.inEca) {
      toast(st.inEca
        ? `<b>${esc(st.name)}</b>가 ECA에 들어왔어요. 스크러버는 쉬어요 — 배당은 입금 기준이라 변화 없어요.`
        : `<b>${esc(st.name)}</b>가 ECA를 벗어났어요. 스크러버 다시 가동 → 경제성 ${fmtCov(st.coverage)}`);
      log(`${st.name} ${st.inEca ? "ECA 진입 · 스크러버 정지" : "ECA 이탈 · 스크러버 가동"}`);
    }
    if (!first && !prev.arrived && st.arrived) log(`${st.name} ${st.to} 도착`);
    const b = covBadge(st);
    const html = `${esc(st.name)} <span class="pill" style="background:${b.color}">${b.label}</span>`;
    if (html !== s.labHtml) { s.lab.e.innerHTML = html; s.labHtml = html; s.lab.w = 0; }
    const key = (x: ShipState) => [x.inEca, x.coverage, x.band, x.name, x.code, x.imo, x.from, x.to].join("|");
    return first || key(prev) !== key(st);
  }
  function onShips(ships: ShipState[]) {
    for (const st of ships) lastSt.set(st.id, st);
    if (paused) { heldShips = ships; return; }
    let dirty = false;
    for (const st of ships) {
      const s = STO.find((x) => x.id === st.id);
      if (s) dirty = applyState(s, st, false) || dirty;
      else ensureLease(st.id);
    }
    if (dirty) { renderFleet(); renderShip(); }
  }
  // 처음 보는 배는 전체 항적을 받아 만든다. 실패하면 5초 뒤 다음 메시지에서 다시
  function ensureLease(id: string) {
    if (loading.has(id) || STO.length + loading.size >= MAX_LEASE || performance.now() - (trackFail.get(id) ?? -1e9) < 5000) return;
    loading.add(id);
    getJson<ShipTrackResponse>(`/ships/${encodeURIComponent(id)}/track?range=all`, ac.signal)
      .then((tr) => {
        const st = lastSt.get(id);
        if (disposed || !st || STO.length >= MAX_LEASE || STO.some((x) => x.id === id)) return;
        const s = mkLease(st, tr);
        s.lab = addL("", "sh", null, s, 0);
        applyState(s, st, true);
        STO.push(s);
        STO.sort((a, b) => a.id.localeCompare(b.id));
        SHIPS = [...GH, ...STO];
        select(autoSel ? STO[0] : sel);
      })
      .catch(() => { if (!disposed) trackFail.set(id, performance.now()); })
      .finally(() => loading.delete(id));
  }
  let zonesReq = false;
  function loadZones() {
    if (zonesFrom === "server" || zonesReq) return;
    zonesReq = true;
    getJson<ZonesResponse>("/zones", ac.signal)
      .then((fc) => { const z = zonesFromGeoJson(fc); if (z.length) buildZones(z, true); else buildZones(FALLBACK_ZONES, false); })
      .catch(() => buildZones(FALLBACK_ZONES, false))
      .finally(() => { zonesReq = false; });
  }
  function refreshTrack(s: Lease) {
    getJson<ShipTrackResponse>(`/ships/${encodeURIComponent(s.id)}/track?range=all`, ac.signal)
      .then((tr) => { if (!disposed && STO.includes(s)) setTrack(s, tr); })
      .catch(() => {});
  }
  function setNet(n: typeof net) {
    if (n === net) return;
    const was = net;
    net = n;
    if (n !== "on" && n !== "idle") {
      // 끊기면 배는 세워 두고, 해와 시계는 마지막 배속으로 화면 혼자 돈다
      if (srv) localRate = srv.rate || localRate;
      srv = null;
      log(n === "nodata" ? "선박 위치를 읽지 못함 · 다시 연결하는 중" : was === "idle" ? "서버에 연결할 수 없음 · 다시 연결하는 중" : "서버 연결 끊김 · 다시 연결하는 중");
    }
    renderFleet();
    hlRate();
  }
  function connect() {
    if (disposed) return;
    let w: WebSocket;
    try {
      w = new WebSocket(wsUrl());
    } catch {
      setNet("off");
      later(connect, 15000);
      return;
    }
    ws = w;
    w.onmessage = (e) => {
      if (ws !== w || disposed) return;
      let m: WsServerMessage;
      try { m = JSON.parse(String(e.data)) as WsServerMessage; } catch { return; }
      if ((m.type !== "snapshot" && m.type !== "ships") || !Array.isArray(m.ships)) return;
      const first = net !== "on";
      wsTry = 0;
      syncClock(m.replay);
      setNet("on");
      onShips(m.ships);
      if (first) { log(`선박 ${m.ships.length}척 추적 중`); loadZones(); }
    };
    w.onclose = (e) => {
      if (ws !== w || disposed) return;
      ws = null;
      setNet(e.code === 1011 ? "nodata" : "off");
      later(connect, Math.min(15000, 1000 * 2 ** wsTry++));
    };
  }

  if (MOB) shipEl.classList.add("mc");
  renderFleet();
  renderShip();
  hlRate();
  tick();
  log("선박 위치를 불러오는 중");
  connect();
  // 구역은 서버 값을 쓰고, 4초 안에 못 받으면 같은 모양의 내장 구역을 먼저 그린다. 서버에 (다시) 붙으면 서버 구역으로 바꾼다
  later(() => buildZones(FALLBACK_ZONES, false), 4000);
  loadZones();
  const load = $("load");
  buildLand()
    .then(() => {
      if (disposed) return;
      load.classList.add("off");
      window.__voyageReady = true;
      later(() => focusTo(HOME_N, HOME_ALT, 2.6), 300);
      later(() => { if (ti < 0) tour(0); }, 3200);
    })
    .catch((e: unknown) => {
      if (disposed) return;
      console.error(e);
      load.textContent = "육지 지도를 불러오지 못했어요. 새로고침해 주세요.";
    });

  const stop = () => {
    disposed = true;
    window.__voyageReady = false;
    ac.abort();
    rateReq?.abort();
    if (ws) {
      const w = ws;
      ws = null;
      w.onmessage = w.onclose = null;
      // 붙는 중에 닫으면 브라우저가 경고를 찍으므로, 붙자마자 닫는다
      if (w.readyState === WebSocket.CONNECTING) w.onopen = () => w.close();
      else w.close();
    }
    cancelAnimationFrame(raf);
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    offs.forEach((f) => f());
    for (const el of [$("zin"), $("zout"), $("zhome"), fleetList, shipEl, spd, $("ghosts"), $("capN"), $("capX"), $("tourBtn")]) { el.onclick = null; el.onchange = null; }
    const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>(), texs = new Set<THREE.Texture>([GM, blank, earthU.wM.value, earthU.rM.value]);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) geos.add(m.geometry);
      if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => mats.add(x));
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    texs.forEach((t) => t.dispose());
    renderer.dispose();
    renderer.forceContextLoss();
    cv.remove();
    LBL.replaceChildren();
    fleetList.replaceChildren();
    shipEl.replaceChildren();
    load.classList.remove("off");
  };
  return {
    stop,
    setHoldings(h) {
      if (disposed) return;
      holdings = h;
      // 다시 그리면 목록·패널의 단추가 새로 생긴다. 키보드 초점이 거기 있었으면 같은 단추로(사라졌으면 보유 칸으로) 돌려놓는다
      const a = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const box = a && fleetList.contains(a) ? fleetList : a && shipEl.contains(a) ? shipEl : null;
      const key = a?.id ? `#${CSS.escape(a.id)}` : a?.dataset.id ? `[data-id="${CSS.escape(a.dataset.id)}"]` : null;
      renderFleet();
      renderShip();
      if (!box) return;
      const back = (key ? box.querySelector<HTMLElement>(key) : null) ?? (box === shipEl ? shipEl.querySelector<HTMLElement>(".mine") : null);
      back?.focus({ preventScroll: true });
    },
  };
}
