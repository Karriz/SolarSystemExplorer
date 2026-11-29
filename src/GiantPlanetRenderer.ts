import * as THREE from 'three'
import { AU_KM, giantPlanetProfiles, type GiantBody, type GiantPlanetProfile } from './giantPlanetProfiles.ts'
import { bodyInfo, parentOf, satelliteOrder, type BodyId } from './ephemeris.ts'
import { atmosphereGeometryShader } from './atmosphereGeometryShader.ts'
import { appearanceNoise } from './appearanceNoise.ts'

const rgb = (v: readonly number[]) => `vec3(${v.map(n => n.toExponential(8)).join(',')})`

/** Proxy bounding-sphere radius (in equatorial planet radii) containing each giant's ring system. */
export const GIANT_RING_BOUNDS: Record<GiantBody, number> = {
  jupiter: 3.22,  // Halo, Main, Amalthea & Thebe gossamer rings out to ~226,000 km
  saturn: 2.32,   // C, B, A rings out to ~137,100 km
  uranus: 2.08,   // Zeta through Epsilon narrow rings out to ~51,500 km
  neptune: 2.60,  // Galle, Le Verrier, Lassell, Arago & Adams rings + arcs out to ~63,500 km
}

/** CPU reference radial optical depth matching GiantPlanetRenderer's GLSL ringTau() profiles. */
export function giantRingOpticalDepthKm(id: GiantBody, km: number, thetaRad = 0): number {
  if (id === 'saturn') {
    if (km < 74658 || km > 136780) return 0
    if (km < 91975) return 0.14
    if (km < 117507) return 1.5
    if (km < 122340) return 0
    if (Math.abs(km - 133590) < 160) return 0.05
    return 0.65
  }
  if (id === 'jupiter') {
    if (km < 92000 || km > 226000) return 0
    let tau = 0
    if (km >= 92000 && km <= 122500) tau += 0.010 * Math.sin(((km - 92000) / 30500) * Math.PI)
    if (km >= 122500 && km <= 129000) tau += 0.032
    if (km > 129000 && km <= 181400) tau += 0.011 * (1 - (km - 129000) / 52400 * 0.65)
    if (km > 181400 && km <= 226000) tau += 0.0045 * (1 - (km - 181400) / 44600 * 0.8)
    return tau
  }
  if (id === 'uranus') {
    if (km < 37500 || km > 51800) return 0
    let tau = km >= 37850 && km <= 41350 ? 0.014 : 0
    const epsHalf = 28 + 38 * (0.5 + 0.5 * Math.cos(thetaRad))
    const bands: readonly [number, number, number][] = [
      [41837, 45, 0.09], [42234, 45, 0.09], [42571, 45, 0.09],
      [44718, 60, 0.16], [45661, 60, 0.15], [47176, 80, 0.11],
      [47627, 65, 0.22], [48300, 65, 0.20], [50024, 55, 0.08],
      [51149, epsHalf, 0.52],
    ]
    for (const [center, halfW, peak] of bands) {
      const d = Math.abs(km - center) / halfW
      if (d < 2.5) tau += peak * Math.exp(-d * d)
    }
    return tau
  }
  if (id === 'neptune') {
    if (km < 40500 || km > 63800) return 0
    let tau = 0
    if (km >= 40900 && km <= 42900) tau += 0.016
    if (Math.abs(km - 53200) < 260) tau += 0.055 * Math.exp(-(((km - 53200) / 140) ** 2))
    if (km >= 53200 && km <= 57200) tau += 0.012
    if (Math.abs(km - 57200) < 220) tau += 0.032 * Math.exp(-(((km - 57200) / 110) ** 2))
    if (Math.abs(km - 62932) < 320) {
      // Adams ring + Liberté, Égalité, Fraternité, Courage bright arcs (~42 deg span)
      let arcBoost = 1.0
      for (const [arcLon, arcW, amp] of [[0.30, 0.04, 1.4], [0.42, 0.05, 2.2], [0.56, 0.06, 2.5], [0.76, 0.09, 3.0]] as const) {
        const dAng = Math.atan2(Math.sin(thetaRad - arcLon), Math.cos(thetaRad - arcLon))
        arcBoost += amp * Math.exp(-((dAng / arcW) ** 2))
      }
      tau += 0.045 * arcBoost * Math.exp(-(((km - 62932) / 140) ** 2))
    }
    return tau
  }
  return 0
}

/** A bounded atmosphere backend: opaque ellipsoidal clouds, upper haze and
 * analytical planetary ring sheets (Jupiter, Saturn, Uranus, Neptune) are
 * integrated along one body-relative ray. No LUTs or full-screen passes per
 * giant. All outputs are linear HDR radiance. */
export class GiantPlanetRenderer {
  readonly profile: GiantPlanetProfile
  readonly proxy: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>
  private readonly body: THREE.Mesh
  private readonly inverse = new THREE.Quaternion()
  private readonly center = new THREE.Vector3()
  private readonly sphere = new THREE.Sphere()
  private readonly frustum = new THREE.Frustum()
  private readonly matrix = new THREE.Matrix4()
  private disposed = false
  private active = false
  private readonly uniforms = {
    eye: { value: new THREE.Vector3() }, sunDirection: { value: new THREE.Vector3() },
    windPhase: { value: 0 },
    sunAngularRadius: { value: 0.0009 },
    moonOccluderCount: { value: 0 },
    moonOccluders: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0)) },
  }
  private readonly moonPos = new THREE.Vector3()

  constructor(id: GiantBody, body: THREE.Mesh) {
    this.profile = giantPlanetProfiles[id]; this.body = body
    const p = this.profile, radius = p.equatorialKm / AU_KM
    // Keep a physical ellipsoid on the body for ray picking. The proxy only
    // bounds shader work; its surface is never used as the visible depth.
    body.geometry.dispose()
    body.geometry = new THREE.SphereGeometry(radius, 128, 96).scale(1, p.polarKm / p.equatorialKm, 1)
    const old = body.material
    if (Array.isArray(old)) old.forEach(m => m.dispose())
    else { if (old instanceof THREE.MeshStandardMaterial) old.map?.dispose(); old.dispose() }
    body.material = new THREE.MeshBasicMaterial({ visible: false })
    const bound = GIANT_RING_BOUNDS[id]
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: true, side: THREE.BackSide,
      vertexShader: `varying vec3 bodyPoint;
        void main(){bodyPoint=position/${radius.toExponential(10)};gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader: this.fragmentShader(),
    })
    this.proxy = new THREE.Mesh(new THREE.SphereGeometry(radius * bound, 80, 48), material)
    this.proxy.geometry.computeBoundingSphere()
    this.proxy.name = `${id} cloud/atmosphere ray boundary`
    this.proxy.raycast = () => {}
    body.add(this.proxy)
  }

  private fragmentShader() {
    const p = this.profile, saturn = p.id === 'saturn', jupiter = p.id === 'jupiter'
    const uranus = p.id === 'uranus', neptune = p.id === 'neptune'
    const light = new THREE.Color(p.cloudLight), dark = new THREE.Color(p.cloudDark)
    return /* glsl */`
      varying vec3 bodyPoint;
      uniform mat4 projectionMatrix;
      uniform mat4 modelViewMatrix;
      uniform vec3 eye;
      uniform vec3 sunDirection;
      uniform float windPhase;
      uniform float sunAngularRadius;
      uniform int moonOccluderCount;
      uniform vec4 moonOccluders[4];
      const float R=${p.equatorialKm.toFixed(4)};
      const float POLAR=${(p.polarKm / p.equatorialKm).toFixed(10)};
      const float TOP=${(1 + p.hazeHeightKm / p.equatorialKm).toFixed(10)};
      const float SCALE=${p.hazeScaleKm.toFixed(5)};
      const vec3 TAU=${rgb(p.hazeOpticalDepth)};
      const vec3 ALBEDO=${rgb(p.hazeAlbedo)};
      const vec3 CLOUD_LIGHT=${rgb(light.toArray())};
      const vec3 CLOUD_DARK=${rgb(dark.toArray())};
      ${atmosphereGeometryShader}
      ${appearanceNoise}
      // Direction need not have unit length after the ellipsoid transform.
      vec2 ellipsoid(vec3 o,vec3 d,float scale) {
        vec3 axes=vec3(1.0,POLAR,1.0)*scale;
        vec3 localD=d/axes;float k=length(localD);
        return atmGeometrySphere(o/axes,localD/k,1.0)/k;
      }
      float narrowRingBand(float km,float center,float physHalf,float aa,float peak) {
        float w=max(physHalf,aa*0.95);
        float d=(km-center)/w;
        float energy=clamp(physHalf/w,0.22,1.0);
        return peak*energy*exp(-d*d);
      }
      float ringTau(float r,float theta) {
        float km=r*R;
        float footprint=max(fwidth(km),1.0),aa=clamp(footprint,15.0,320.0);
        ${saturn ? `
        float base=0.0;
        if(km<74300.0||km>137100.0) return 0.0;
        base+=0.14*smoothstep(74658.0-aa,74658.0+aa,km)*(1.0-smoothstep(91975.0-aa,91975.0+aa,km));
        base+=1.5*smoothstep(91975.0-aa,91975.0+aa,km)*(1.0-smoothstep(117507.0-aa,117507.0+aa,km));
        base+=0.65*smoothstep(122340.0-aa,122340.0+aa,km)*(1.0-smoothstep(136780.0-aa,136780.0+aa,km));
        float detail=0.82+0.12*sin(km*0.0021)+0.07*sin(km*0.0062);
        float fine=(0.06*sin(km*0.014)+0.025*sin(km*0.051))*(1.0-smoothstep(40.0,180.0,footprint));
        detail+=fine;
        float enckeWidth=max(1.0,160.0-aa);
        float encke=1.0-0.92*(1.0-smoothstep(enckeWidth,160.0+aa,abs(km-133590.0)));
        return base*detail*encke;` : jupiter ? `
        // Jupiter's dusty Halo, Main, Amalthea gossamer, and Thebe gossamer rings.
        // Optical depth is gently boosted for space-view visibility; strongly enhanced in forward scatter.
        if(km<91500.0||km>226800.0) return 0.0;
        float tau=0.0;
        float halo=smoothstep(92000.0,104000.0,km)*(1.0-smoothstep(118000.0,123500.0,km));
        tau+=0.010*halo;
        float mainR=smoothstep(122500.0-aa,122500.0+aa,km)*(1.0-smoothstep(129000.0-aa,129000.0+aa,km));
        float mainPeak=0.75+0.25*smoothstep(125500.0,128200.0,km);
        tau+=0.032*mainR*mainPeak;
        float ama=smoothstep(128800.0-aa,129400.0+aa,km)*(1.0-smoothstep(181000.0-aa,182000.0+aa,km));
        float amaGrad=mix(1.0,0.35,clamp((km-129000.0)/52400.0,0.0,1.0));
        tau+=0.011*ama*amaGrad;
        float thebe=smoothstep(181200.0-aa,182200.0+aa,km)*(1.0-smoothstep(225000.0-aa,226400.0+aa,km));
        float thebeGrad=mix(1.0,0.18,clamp((km-181400.0)/44600.0,0.0,1.0));
        tau+=0.0045*thebe*thebeGrad;
        return tau;` : uranus ? `
        // Uranus's 10 classical narrow dark rings (6,5,4,alpha,beta,eta,gamma,delta,lambda,epsilon) + inner zeta dust sheet.
        if(km<37200.0||km>52200.0) return 0.0;
        float tau=0.0;
        float zeta=smoothstep(37850.0-aa,38600.0+aa,km)*(1.0-smoothstep(40900.0-aa,41400.0+aa,km));
        tau+=0.014*zeta;
        tau+=narrowRingBand(km,41837.0,45.0,aa,0.09);
        tau+=narrowRingBand(km,42234.0,45.0,aa,0.09);
        tau+=narrowRingBand(km,42571.0,45.0,aa,0.09);
        tau+=narrowRingBand(km,44718.0,60.0,aa,0.16);
        tau+=narrowRingBand(km,45661.0,60.0,aa,0.15);
        tau+=narrowRingBand(km,47176.0,80.0,aa,0.11);
        tau+=narrowRingBand(km,47627.0,65.0,aa,0.22);
        tau+=narrowRingBand(km,48300.0,65.0,aa,0.20);
        tau+=narrowRingBand(km,50024.0,55.0,aa,0.08);
        // Eccentric Epsilon ring varies smoothly in width from ~20 km to ~96 km around azimuth
        float epsHalf=28.0+38.0*(0.5+0.5*cos(theta));
        tau+=narrowRingBand(km,51149.0,epsHalf,aa,0.52);
        return tau;` : neptune ? `
        // Neptune's Galle, Le Verrier, Lassell, Arago, and Adams rings (with Liberté/Égalité/Fraternité/Courage arcs).
        if(km<40200.0||km>64000.0) return 0.0;
        float tau=0.0;
        float galle=smoothstep(40900.0-aa,41400.0+aa,km)*(1.0-smoothstep(42400.0-aa,42900.0+aa,km));
        tau+=0.016*galle;
        tau+=narrowRingBand(km,53200.0,140.0,aa,0.055);
        float lassell=smoothstep(53200.0-aa,53600.0+aa,km)*(1.0-smoothstep(57000.0-aa,57300.0+aa,km));
        tau+=0.012*lassell;
        tau+=narrowRingBand(km,57200.0,110.0,aa,0.032);
        float adamsBase=narrowRingBand(km,62932.0,140.0,aa,0.045);
        if(adamsBase>0.0001) {
          float arcBoost=1.0;
          float d1=atan(sin(theta-0.30),cos(theta-0.30)); arcBoost+=1.4*exp(-(d1*d1)/(0.04*0.04));
          float d2=atan(sin(theta-0.42),cos(theta-0.42)); arcBoost+=2.2*exp(-(d2*d2)/(0.05*0.05));
          float d3=atan(sin(theta-0.56),cos(theta-0.56)); arcBoost+=2.5*exp(-(d3*d3)/(0.06*0.06));
          float d4=atan(sin(theta-0.76),cos(theta-0.76)); arcBoost+=3.0*exp(-(d4*d4)/(0.09*0.09));
          tau+=adamsBase*arcBoost;
        }
        return tau;` : 'return 0.0;'}
      }
      float ringSun(vec3 q) {
        ${saturn || uranus ? `
        if(abs(sunDirection.y)<0.00001) return 1.0;
        float t=-q.y/sunDirection.y;
        if(t<=0.00001) return 1.0;
        vec2 rp=(q+t*sunDirection).xz;
        float tau=ringTau(length(rp),atan(rp.y,rp.x));
        return exp(-tau/max(0.015,abs(sunDirection.y)));` : 'return 1.0;'}
      }
      float moonDiscVisibility(float rSun,float rOcc,float d) {
        if(rSun<=0.0||rOcc<=0.0) return 1.0;
        if(d>=rSun+rOcc) return 1.0;
        if(d<=abs(rSun-rOcc)) return rOcc>=rSun?0.0:max(0.0,1.0-(rOcc/rSun)*(rOcc/rSun));
        float c1=clamp((d*d+rSun*rSun-rOcc*rOcc)/(2.0*d*rSun),-1.0,1.0);
        float c2=clamp((d*d+rOcc*rOcc-rSun*rSun)/(2.0*d*rOcc),-1.0,1.0);
        float term=max(0.0,(-d+rSun+rOcc)*(d+rSun-rOcc)*(d-rSun+rOcc)*(d+rSun+rOcc));
        float overlap=rSun*rSun*acos(c1)+rOcc*rOcc*acos(c2)-0.5*sqrt(term);
        return clamp(1.0-overlap/(3.14159265359*rSun*rSun),0.0,1.0);
      }
      float moonEclipse(vec3 q) {
        float vis=1.0;
        for(int i=0;i<4;i++) {
          if(i>=moonOccluderCount) break;
          vec4 occ=moonOccluders[i];
          if(occ.w<=0.0) continue;
          vec3 v=occ.xyz-q;
          float t=dot(v,sunDirection);
          if(t<=0.0) continue;
          float h=length(v-t*sunDirection);
          float dist=sqrt(t*t+h*h);
          if(dist<=occ.w){vis=0.0;continue;}
          vis*=moonDiscVisibility(sunAngularRadius,asin(min(1.0,occ.w/dist)),asin(min(1.0,h/dist)));
        }
        return vis;
      }
      float solarVisibility(vec3 q) {
        vec2 block=ellipsoid(q,sunDirection,0.99999);
        return (block.y>max(0.00001,block.x)?0.0:1.0)*ringSun(q)*moonEclipse(q);
      }
      vec3 cloudColor(vec3 n) {
        float lat=asin(clamp(n.y,-1.0,1.0));
        // Bounded periodic shear is continuous at date/longitude wraps.
        float drift=0.10*sin(windPhase+lat*9.0);
        float c=cos(drift),s=sin(drift);
        vec3 flow=vec3(c*n.x-s*n.z,n.y,s*n.x+c*n.z);
        float turbulence=filteredFbm(flow*vec3(19.0,36.0,19.0));
        float fine=filteredFbm(flow*vec3(66.0,115.0,66.0));
        float closeDetail=0.24*filteredFbm(flow*vec3(650.0,1300.0,650.0))
          +0.15*filteredFbm(flow*vec3(2400.0,4800.0,2400.0));
        float warped=lat+0.035*turbulence+0.009*sin(18.0*flow.x+10.0*flow.z+lat*31.0);
        ${jupiter ? `
        float belt=0.68*exp(-pow((warped-0.27)/0.095,2.0))
          +0.88*exp(-pow((warped+0.27)/0.105,2.0))
          +0.50*exp(-pow((warped-0.54)/0.07,2.0))
          +0.46*exp(-pow((warped+0.56)/0.08,2.0));
        float polar=smoothstep(0.78,1.34,abs(lat));
        belt=clamp(belt+0.36*polar+0.15*turbulence+0.07*sin(warped*90.0),0.0,1.0);
        vec3 color=mix(CLOUD_LIGHT,CLOUD_DARK,belt);
        color*=1.0+0.20*turbulence+0.11*fine;
        // Bluish-gray NEB equatorial festoons / hot-spot plumes (~7.5 deg N)
        float lonBase=atan(n.z,n.x);
        float festWave=sin(lonBase*11.0-warped*24.0+2.4*turbulence);
        float festoon=exp(-pow((warped-0.13-0.025*festWave)/0.036,2.0))*smoothstep(0.35,0.92,festWave);
        color=mix(color,vec3(0.46,0.52,0.58),festoon*0.42);
        // Juno-observed blue-gray polar regions with circumpolar cyclones (|lat| > 70 deg)
        if(abs(lat)>1.15) {
          float pr=length(n.xz);
          float pa=atan(n.z,n.x);
          float polyN=n.y>0.0?8.0:5.0;
          float cycRing=exp(-pow((pr-0.135)/0.055,2.0))*(0.5+0.5*cos(pa*polyN+1.5*turbulence));
          float poleCap=smoothstep(1.18,1.42,abs(lat));
          vec3 junoSlate=mix(vec3(0.28,0.34,0.40),vec3(0.46,0.52,0.58),cycRing*0.7+0.3*(0.5+turbulence));
          color=mix(color,junoSlate,poleCap*0.72);
        }
        // Great Red Spot (~22 deg S) with bright cream hollow collar
        float lon=lonBase-1.15;
        vec2 v=vec2(atan(sin(lon),cos(lon))/0.19,(lat+0.385)/0.085);
        float vRadius=length(v),angle=atan(v.y,v.x)+3.2*exp(-vRadius);
        vec3 swirl=vec3(cos(angle),sin(angle),0.4)*vRadius*9.0;
        float grsCollar=exp(-pow((vRadius-1.10)/0.22,2.0));
        color=mix(color,CLOUD_LIGHT*1.06,grsCollar*0.45);
        float storm=1.0-smoothstep(0.72,1.14,vRadius+0.12*turbulence);
        vec3 red=mix(vec3(0.43,0.18,0.09),vec3(0.70,0.38,0.22),
          0.5+0.13*sin(11.0*vRadius+angle*2.0+5.0*filteredFbm(swirl))+0.65*filteredFbm(swirl));
        color=mix(color,red,storm);
        // Oval BA ("Red Spot Jr.", ~33 deg S)
        float lonBA=lonBase-2.25;
        vec2 vBA=vec2(atan(sin(lonBA),cos(lonBA))/0.095,(lat+0.575)/0.052);
        float rBA=length(vBA);
        float baRing=exp(-pow((rBA-0.78)/0.26,2.0));
        float baFill=1.0-smoothstep(0.55,1.02,rBA+0.08*turbulence);
        vec3 baCol=mix(vec3(0.76,0.56,0.42),vec3(0.92,0.88,0.82),baRing*0.65);
        color=mix(color,baCol,baFill*0.85);
        // String of South Temperate white anticyclonic ovals (~41 deg S)
        float ovalLat=exp(-pow((lat+0.715)/0.032,2.0));
        float ovalLon=pow(max(0.0,cos((lonBase+0.4)*2.0)),26.0);
        color=mix(color,vec3(0.94,0.92,0.88),clamp(ovalLat*ovalLon*1.2,0.0,0.82));
        return max(color*(1.0+closeDetail),vec3(0.0));` : saturn ? `
        float bands=0.5+0.24*sin(warped*35.0)+0.11*sin(warped*76.0+1.8*turbulence)
          +0.34*turbulence;
        // Subtle cream equatorial zone and golden-ochre mid-latitude belts
        float eqBright=exp(-pow(lat/0.18,2.0))*0.24;
        vec3 color=mix(CLOUD_LIGHT,CLOUD_DARK,clamp(bands-eqBright,0.0,1.0));
        color*=1.0+0.10*(turbulence+fine);
        // Cassini North Polar Hexagon (~78 deg N) & dark North Polar Vortex eye
        if(lat>1.12) {
          float pr=length(n.xz);
          float pa=atan(n.z,n.x)+windPhase*0.20;
          float hexR=pr/(1.0+0.088*cos(6.0*pa));
          float inHex=1.0-smoothstep(0.215,0.265,hexR);
          float hexJet=exp(-pow((hexR-0.232)/0.018,2.0));
          float hexInner=exp(-pow((hexR-0.145)/0.032,2.0));
          float eye=1.0-smoothstep(0.018,0.046,pr);
          vec3 hexTeal=mix(vec3(0.46,0.54,0.52),vec3(0.72,0.68,0.52),hexInner*0.65+0.18*sin(hexR*140.0));
          color=mix(color,hexTeal,inHex*0.78);
          color=mix(color,vec3(0.84,0.78,0.60),hexJet*0.55);
          color=mix(color,vec3(0.32,0.21,0.15),eye*0.82);
        }
        // Subtle South Polar Vortex eye
        if(lat<-1.40) {
          float spEye=1.0-smoothstep(0.025,0.075,length(n.xz));
          color=mix(color,vec3(0.38,0.34,0.28),spEye*0.55);
        }
        return color*(1.0+closeDetail);` : uranus ? `
        float bands=0.5+0.16*sin(warped*26.0)+0.07*sin(warped*62.0+turbulence)
          +0.10*turbulence;
        vec3 color=mix(CLOUD_LIGHT,CLOUD_DARK,clamp(bands,0.0,1.0));
        color*=1.0+0.03*(turbulence+fine);
        // Observed HST/JWST bright photochemical North Polar Hood & polar collar (~45-90 deg N)
        float hood=smoothstep(0.74,1.18,lat);
        float collar=exp(-pow((lat-0.84)/0.065,2.0));
        vec3 hoodTint=vec3(0.83,0.92,0.91);
        color=mix(color,hoodTint,clamp(hood*0.42+collar*0.18,0.0,0.55));
        // Subtle southern twilight darkening and faint methane cloud wisps
        float sDim=smoothstep(-0.75,-1.35,lat);
        color*=1.0-0.14*sDim;
        float wisp=pow(max(0.0,turbulence+fine+0.08),4.5)*1.4*exp(-pow((lat-0.52)/0.14,2.0));
        color=mix(color,vec3(0.86,0.95,0.96),clamp(wisp,0.0,0.35));
        return color*(1.0+closeDetail*0.55);` : `
        float bands=0.5+0.22*sin(warped*34.0)+0.11*sin(warped*72.0+2.0*turbulence)
          +0.26*turbulence;
        vec3 color=mix(CLOUD_LIGHT,CLOUD_DARK,clamp(bands,0.0,1.0));
        color*=1.0+0.07*(turbulence+fine);
        // Great Dark Spot (~20 deg S) + bright white methane-ice companion clouds
        float lonBase=atan(n.z,n.x);
        float lonGDS=lonBase-0.85;
        vec2 vGDS=vec2(atan(sin(lonGDS),cos(lonGDS))/0.20,(lat+0.35)/0.095);
        float rGDS=length(vGDS);
        float gds=1.0-smoothstep(0.58,1.08,rGDS+0.12*turbulence);
        color=mix(color,vec3(0.14,0.23,0.44),gds*0.76);
        vec2 vComp=vec2((atan(sin(lonGDS-0.08),cos(lonGDS-0.08)))/0.22,(lat+0.44)/0.042);
        float comp=exp(-dot(vComp,vComp)*1.6)*smoothstep(-0.08,0.28,turbulence+fine+0.18);
        color=mix(color,vec3(0.88,0.94,0.98),clamp(comp*0.92,0.0,0.85));
        // Dark Spot 2 ("Wizard's Eye", ~54 deg S) with bright central methane cloud
        float lonD2=lonBase+1.75;
        vec2 vD2=vec2(atan(sin(lonD2),cos(lonD2))/0.13,(lat+0.94)/0.068);
        float rD2=length(vD2);
        color=mix(color,vec3(0.16,0.25,0.45),(1.0-smoothstep(0.55,1.02,rD2))*0.68);
        color=mix(color,vec3(0.86,0.92,0.96),(1.0-smoothstep(0.18,0.42,rD2))*0.72);
        // High-altitude methane cirrus streaks & South Polar Collar (~65 deg S)
        float collarS=exp(-pow((lat+1.14)/0.07,2.0));
        color=mix(color,vec3(0.22,0.34,0.52),collarS*0.35);
        float clouds=pow(max(0.0,turbulence+fine+0.12),4.0)*3.2*exp(-pow((lat+0.50)/0.20,2.0));
        color=mix(color,vec3(0.80,0.88,0.92),clamp(clouds,0.0,0.65));
        return color*(1.0+closeDetail);`}
      }
      // Exponential upper haze. Analytic cloud boundary clips this interval;
      // ring intersections split it so haze is never flattened across rings.
      void haze(vec3 o,vec3 d,float start,float end,inout vec3 L,inout vec3 T) {
        if(end<=start) return;
        float stepSize=(end-start)/12.0;
        float phase=atmGeometryRayleighPhase(dot(d,sunDirection));
        for(int i=0;i<12;i++) {
          vec3 q=o+d*(start+(float(i)+0.5)*stepSize);
          float altitude=max(0.0,(length(q/vec3(1.0,POLAR,1.0))-1.0)*R);
          vec3 extinction=TAU/SCALE*exp(-altitude/SCALE);
          vec3 segmentT=exp(-extinction*stepSize*R);
          float daylight=solarVisibility(q);
          vec3 source=ALBEDO*(phase*daylight*2.2+0.018*daylight);
          L+=T*(vec3(1.0)-segmentT)*source;
          T*=segmentT;
        }
      }
      void main() {
        vec3 d=normalize(bodyPoint-eye);
        vec2 air=ellipsoid(eye,d,TOP);
        vec2 cloud=ellipsoid(eye,d,1.0);
        float cloudT=cloud.x>=0.0&&cloud.y>=cloud.x?cloud.x:1e20;
        float ringT=1e20,tau=0.0;
        if(abs(d.y)>1e-7) {
          float t=-eye.y/d.y;
          if(t>0.0){vec2 rp=(eye+d*t).xz;tau=ringTau(length(rp),atan(rp.y,rp.x));if(tau>0.0)ringT=t;}
        }
        bool hitCloud=cloudT<1e19,hitRing=ringT<cloudT;
        float start=max(0.0,air.x),end=min(air.y,cloudT);
        bool hitHaze=air.y>start&&end>start;
        if(!hitCloud&&!hitRing&&!hitHaze) discard;
        vec3 L=vec3(0.0),T=vec3(1.0);
        if(hitHaze) haze(eye,d,start,min(end,ringT),L,T);
        if(hitRing) {
          vec3 q=eye+d*ringT;
          float alpha=1.0-exp(-tau/max(${saturn ? '0.003' : '0.08'},abs(d.y)));
          vec2 shadow=ellipsoid(q,sunDirection,1.0);
          float lit=(shadow.y>max(0.0001,shadow.x)?0.0:1.0)*moonEclipse(q);
          bool sameFace=d.y*sunDirection.y<0.0;
          ${saturn ? `
          float illumination=lit*(sameFace?(0.30+0.65*sqrt(abs(sunDirection.y))):0.13)+0.008;
          vec3 ringColor=mix(vec3(0.46,0.40,0.29),vec3(0.72,0.66,0.51),clamp(tau,0.0,1.0));` : jupiter ? `
          float fwd=1.0+3.2*pow(max(0.0,dot(d,sunDirection)),3.5);
          float illumination=lit*(0.42+0.35*sqrt(abs(sunDirection.y)))*fwd+0.010;
          vec3 ringColor=vec3(0.68,0.56,0.44);` : uranus ? `
          float fwd=1.0+1.6*pow(max(0.0,dot(d,sunDirection)),3.0);
          float illumination=lit*(sameFace?(0.32+0.48*sqrt(abs(sunDirection.y))):0.22)*fwd+0.012;
          vec3 ringColor=mix(vec3(0.36,0.40,0.44),vec3(0.64,0.69,0.74),clamp(tau*1.8,0.0,1.0));` : `
          float fwd=1.0+2.4*pow(max(0.0,dot(d,sunDirection)),3.5);
          float illumination=lit*(0.38+0.42*sqrt(abs(sunDirection.y)))*fwd+0.012;
          vec3 ringColor=mix(vec3(0.42,0.48,0.56),vec3(0.72,0.78,0.86),clamp(tau*4.0,0.0,1.0));`}
          L+=T*alpha*ringColor*illumination;T*=1.0-alpha;
        }
        if(hitHaze&&ringT<end) haze(eye,d,max(start,ringT),end,L,T);
        if(hitCloud) {
          vec3 q=eye+d*cloudT;
          vec3 n=normalize(q/vec3(1.0,POLAR,1.0));
          vec3 normal=normalize(q/vec3(1.0,POLAR*POLAR,1.0));
          float mu=max(0.0,dot(normal,sunDirection)),view=max(0.025,dot(normal,-d));
          // A mild cloud multiple-scattering limb law preserves cloud contrast
          // without the plastic Lambert edge of a bare standard material.
          float diffuse=mu*(0.62+0.38/(mu+view+0.12));
          float eclipse=moonEclipse(q);
          ${saturn ? `
          float ringLitFace=smoothstep(0.0,0.28,abs(sunDirection.y))*step(0.0,n.y*sunDirection.y);
          float ringShine=ringLitFace*smoothstep(0.02,0.35,abs(n.y))*(1.0-smoothstep(0.55,0.92,abs(n.y)))*0.055;
          vec3 ringFill=vec3(0.95,0.87,0.68)*ringShine;
          ` : 'vec3 ringFill=vec3(0.0);'}
          vec3 color=cloudColor(n)*(diffuse*(0.92*ringSun(q)*eclipse+0.035*eclipse)+0.002+ringFill);
          L+=T*color;T=vec3(0.0);
        }
        float alpha=clamp(1.0-dot(T,vec3(1.0/3.0)),0.0,1.0);
        if(alpha<0.0005) discard;
        float depthT=${saturn ? 'min(cloudT,ringT)' : 'hitCloud ? cloudT : (alpha > 0.35 ? ringT : 1e20)'};
        if(depthT>1e19) depthT=hitHaze ? start : 1e20;
        if(depthT>1e19) {
          gl_FragDepth=0.99999;
        } else {
          vec4 clip=projectionMatrix*modelViewMatrix*vec4((eye+d*depthT)*(R/${AU_KM.toFixed(1)}),1.0);
          gl_FragDepth=clamp(0.5*clip.z/clip.w+0.5,0.0,1.0);
        }
        gl_FragColor=vec4(L/max(alpha,1e-6),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  }

  update(camera: THREE.Camera, date: Date, sun: THREE.Vector3, bodies?: Map<BodyId, THREE.Mesh>) {
    if (this.disposed) return
    this.body.updateWorldMatrix(true, false);camera.updateMatrixWorld()
    this.body.getWorldPosition(this.center)
    this.body.getWorldQuaternion(this.inverse).invert()
    this.uniforms.eye.value.copy(camera.position).sub(this.center).applyQuaternion(this.inverse).multiplyScalar(AU_KM / this.profile.equatorialKm)
    const sunDelta = sun.clone().sub(this.center)
    const sunDistKm = Math.max(bodyInfo.sun.radiusKm * 1.1, sunDelta.length() * AU_KM)
    this.uniforms.sunAngularRadius.value = Math.asin(Math.min(1, bodyInfo.sun.radiusKm / sunDistKm))
    this.uniforms.sunDirection.value.copy(sunDelta).normalize().applyQuaternion(this.inverse)
    this.uniforms.windPhase.value = ((date.getTime() / 86400000 - 10957.5) * .035) % (Math.PI * 2)
    let moonCount = 0
    if (bodies) {
      // Pick the 4 largest moons of this giant so major eclipse shadows (Galileans, Titan/Rhea, etc.) always win slots.
      const candidates = satelliteOrder
        .filter(sat => parentOf(sat) === this.profile.id && bodies.has(sat))
        .sort((a, b) => bodyInfo[b].radiusKm - bodyInfo[a].radiusKm)
      for (const sat of candidates) {
        if (moonCount >= 4) break
        const mesh = bodies.get(sat)!
        mesh.getWorldPosition(this.moonPos)
        this.moonPos.sub(this.center).applyQuaternion(this.inverse).multiplyScalar(AU_KM / this.profile.equatorialKm)
        this.uniforms.moonOccluders.value[moonCount].set(
          this.moonPos.x, this.moonPos.y, this.moonPos.z, bodyInfo[sat].radiusKm / this.profile.equatorialKm,
        )
        moonCount++
      }
    }
    this.uniforms.moonOccluderCount.value = moonCount
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix)
    this.sphere.copy(this.proxy.geometry.boundingSphere!)
    this.sphere.center.copy(this.center)
    const distance = camera.position.distanceTo(this.center)
    this.active = this.body.visible && this.frustum.intersectsSphere(this.sphere) && (distance < this.sphere.radius || this.sphere.radius / distance * Math.abs(camera.projectionMatrix.elements[5]) > .0001)
    this.proxy.visible = this.active
  }
  metrics() {
    return { active: this.active, disposed: this.disposed, profile: this.profile.id, backend: 'bounded ellipsoid cloud/haze transport',
      referencePressureBar: this.profile.referencePressureBar, equatorialKm: this.profile.equatorialKm, polarKm: this.profile.polarKm,
      geometryBytes: [this.body.geometry, this.proxy.geometry].reduce((sum, geometry) => sum
        + Object.values(geometry.attributes).reduce((bytes, attribute) => bytes + attribute.array.byteLength, 0)
        + (geometry.index?.array.byteLength ?? 0), 0),
      textureBytes: 0, hazeSteps: 12, appearance: 'Modeled clouds and haze; illustrative motion; no live weather' }
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true;this.active = false
    this.proxy.removeFromParent();this.proxy.geometry.dispose();this.proxy.material.dispose()
  }
}
