import { Vector3, Color, MathUtils } from './engine/math/index.js';
import { GPU } from './engine/gpu/GPU.js';
import { FrameUniforms, G } from './engine/render/Frame.js';
import { SunShadows } from './engine/render/Shadows.js';
import { Engine } from './field/core/Engine.js';
import { SceneRenderer, LAYERS } from './field/core/SceneRenderer.js';
import { Atmosphere, SUN_ILLUMINANCE } from './field/sky/Atmosphere.js';
import { Sky } from './field/sky/Sky.js';
import { SkyProClouds } from './field/sky/SkyProClouds.js';
import { Environment } from './field/sky/Environment.js';
import { TerrainData } from './field/world/TerrainData.js';
import { TerrainGPU } from './field/world/TerrainGPU.js';
import { prepareAerial } from './field/world/terrain/Aerial.js';
import { Terrain } from './field/world/Terrain.js';
import { installGroundBounce } from './field/materials/GroundBounce.js';
import { Underwater } from './field/post/Underwater.js';
import { AirHaze } from './field/post/AirHaze.js';
import { PostFX } from './field/post/PostFX.js';
import { updateCameraVelocity, resetCameraVelocity } from './field/post/CameraVelocity.js';
import { Vegetation } from './field/world/Vegetation.js';
import { loadTwigs, SHADOW_LAYER } from './field/world/vegetation/MeshTrees.js';
import { Rain } from './field/Rain.js';
import { checkOutput } from '../frame.js';
import { sun } from '../weather.js';
import { Items, loadFacade } from './items.js';
import { BakedLight } from './baked.js';
import { loadBaked } from '../baked.js';
import { createTown, townTrees, townInfo } from './town.js';

// The house and yard are z-up. The renderer converts to y-up.
const HAZE_BASE = 0.55;
const _color = new Color();
const up = ( p, o ) => [ p[ 0 ] + o[ 0 ], p[ 2 ] + o[ 2 ], - ( p[ 1 ] + o[ 1 ] ) ];

export class TwField {

	constructor( canvas, trees, list = [] ) {

		this.canvas = canvas;
		this.engine = new Engine( canvas );
		this.rainLevel = 0;
		this.wet = 0;
		this.time = 0;
		this.quality = { scale: 1, auto: true };
		this._frameMs = 16;
		this._slow = 0;
		this._fast = 0;
		this.exposure = 0.66;
		this.overcastLevel = 0;
		this.windVector = new Vector3( 2, 0, 0 );
		this._sun = new Vector3( 0, 1, 0 );
		this._env = '';
		this._last = 0;
		this._eye = new Vector3();
		this._look = new Vector3();
		this.trees = trees;
		this.list = list;

	}

	async init() {

		const engine = this.engine;
		await engine.init();
		const info = GPU.adapter.info;
		if ( info?.isFallbackAdapter || /swiftshader|llvmpipe/i.test( info?.architecture || '' ) ) throw new Error( 'Software adapter' );
		const root = import.meta.env?.BASE_URL || './';
		const [ aerial, facade, baked ] = await Promise.all( [ prepareAerial(), loadFacade( root ), loadBaked( this.list, root ), loadTwigs( root ) ] );
		const { scene, camera } = engine;
		this.scene = scene;
		this.camera = camera;
		camera.near = 0.03;
		camera.far = 80000;
		camera.updateProjectionMatrix();
		G.seaLevel.value = - 40;
		G.cameraUnderwater.value = 0;
		G.windDir.value.set( 1, 0 );

		this.atmosphere = new Atmosphere( engine );
		this.sky = new Sky( this.atmosphere );
		this.clouds = new SkyProClouds( engine, this.atmosphere );
		if ( this.clouds.ready ) await this.clouds.ready;
		this.sky.clouds = this.clouds;

		this.shadows = new SunShadows( { size: 2048, splits: [ 10, 60, 400 ], lightMargin: 200, normalBias: [ 0.015, 0.06, 0.3 ], bias: 0.00002 } );
		this.shadows.layerMask = ( 1 << LAYERS.OPAQUE ) | ( 1 << LAYERS.TRANSPARENT ) | ( 1 << SHADOW_LAYER );
		this.environment = new Environment( engine, scene, this.sky );

		this.aerial = aerial;
		this.terrainData = new TerrainData();
		this.terrainGPU = new TerrainGPU( this.terrainData );
		this.terrain = new Terrain( { scene, terrainData: this.terrainData, terrainGPU: this.terrainGPU, renderer: engine } );
		this.baked = baked && new BakedLight( baked );
		installGroundBounce( { terrain: this.terrainGPU, clouds: this.clouds } );

		this.sceneRenderer = new SceneRenderer( engine.meshRenderer, scene, camera );
		if ( this.sky.background ) this.sceneRenderer.background = this.sky.background;
		this.terrain.mesh.staticVelocity = true;
		this.vegetation = new Vegetation( { scene, terrain: this.terrainData, trees: this.treeRecords( this.trees ) } );
		this.rain = new Rain( this );
		this.items = new Items( scene, facade, this.baked );
		if ( baked ) this.list = this.items.addHouse( baked.map, this.list );
		this.town = await createTown( this );
		if ( townInfo.loaded ) this.terrain.startImagery();

		this.underwater = new Underwater( { depthTexture: this.sceneRenderer.sceneRT.depthTexture, maskTexture: this.sceneRenderer.waterMaskTexture } );
		this.haze = new AirHaze( {
			depthTexture: this.sceneRenderer.sceneRT.depthTexture, underwater: this.underwater, atmosphere: this.atmosphere,
			sky: this.sky, clouds: this.clouds, terrain: this.terrainGPU, csm: this.shadows,
		} );
		this.post = new PostFX( engine, { sceneRenderer: this.sceneRenderer, camera, underwater: this.underwater, clouds: this.clouds, sunDir: this.atmosphere.sunDir, haze: this.haze } );
		engine.onResize.push( () => this.post && this.setRenderScale( this.quality.scale ) );
		this.haze.enabled.value = 1;
		await this.precompile();
		if ( GPU.failure ) throw GPU.failure;

	}

	// app tree positions ( z-up x, y ) to world records ( y-up )
	treeRecords( t ) {

		const out = [];
		if ( ! t ) return out;
		// yard trees are grown one by one to their yard_geo size ( exact: trunk radius set ), the rest by species
		if ( t.trees ) for ( const k of t.trees ) out.push( { x: k.x, y: 0, z: - k.y, h: k.h, w: k.crown * 2, trunk: k.trunk, sp: k.sp || ( k.kind === 'conifer' ? 'spruce' : 'oak' ), conifer: k.kind === 'conifer' } );
		else for ( const [ x, y ] of t.firs || [] ) out.push( { x, y: 0, z: - y, h: 9, w: 5.5, conifer: true, sp: 'spruce' } );
		const dims = { walnut: [ 9, 5.6 ], stone: [ 4.6, 3.8 ] };
		for ( const [ x, y, r, kind ] of t.orchard || [] ) {

			const d = dims[ kind ] || [ 6, 5.5 ], k = 1 + ( ( r ?? 0.5 ) - 0.5 ) * 0.16;
			out.push( { x, y: 0, z: - y, h: d[ 0 ] * k, w: d[ 1 ] * k, sp: kind === 'stone' ? 'stone' : 'walnut', conifer: false } );

		}
		for ( const [ x, y ] of t.birches || [] ) out.push( { x, y: 0, z: - y, h: 6.5, w: 3.4, conifer: false, sp: 'birch' } );
		if ( this.townTreesOn !== false ) for ( const k of townTrees ) out.push( { x: k.x, y: 0, z: - k.y, h: k.h, w: k.crown * 2, sp: k.kind === 'conifer' ? 'spruce' : k.kind === 'walnut' || k.kind === 'stone' ? k.kind : 'oak', conifer: k.kind === 'conifer' } );
		return out;

	}

	async precompile() {

		const mr = this.engine.meshRenderer;
		if ( ! this.post._built ) {

			this.post._build();
			this.post._outW = 0;

		}

		await GPU.pipelinesReady();
		const tri = new Float32Array( [ 0, 0, 0, 1, 0, 0, 0, 1, 0 ] );
		const m = { elements: [ 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 ] };
		const dummy = [ 0, 5, 10, 15 ].map( ( k ) => ( { p: tri, matrix: m, color: '#ffffff', alpha: k === 5 ? 0.5 : 1, kind: k } ) );
		this.items.update( dummy, [ 0, 0, 0 ] );
		mr.precompiling = true;
		try {
			this.step( 1 / 60, { eye: [ 0, 0, 1.6 ], target: [ 1, 0, 1.6 ], origin: [ 0, 0, 0 ], up: [ 0, 0, 1 ], fov: 0.9, s: { cloud: 28, haze: 22, rain: 0, wind: 2, lat: 39, day: 168, hour: 15 }, wind: 2 } );
		} finally {
			mr.precompiling = false;
		}
		await GPU.pipelinesReady();
		await GPU.queue.onSubmittedWorkDone();
		for ( let i = 0; i < 2; i ++ ) {

			this.step( 1 / 60, { eye: [ 0, 0, 1.6 ], target: [ 1, 0, 1.6 ], origin: [ 0, 0, 0 ], up: [ 0, 0, 1 ], fov: 0.9, s: { cloud: 28, haze: 22, rain: 0, wind: 2, lat: 39, day: 168, hour: 15 }, wind: 2 } );
			await GPU.queue.onSubmittedWorkDone();

		}

		this.items.update( [], [ 0, 0, 0 ] );

	}

	// sun, clouds, haze, rain and wind from the app's state
	setWeather( s, wind ) {

		const key = `${ s.cloud }|${ s.haze }|${ s.rain }|${ wind }`;
		const sd = sun( s );
		this._sun.set( sd[ 0 ], sd[ 2 ], - sd[ 1 ] ).normalize();
		if ( key === this._env ) return;
		this._env = key;
		const cover = MathUtils.clamp( ( s.cloud ?? 0 ) / 100, 0, 1 );
		this.rainLevel = MathUtils.clamp( ( s.rain ?? 0 ) / 100, 0, 1 );
		G.windDir.value.set( 1, 0 );
		G.windSpeed.value = wind;
		this.windVector.set( wind, 0, 0 );
		this.clouds.coverage.value = cover <= 0.02 ? 0 : 0.3 + Math.min( cover, 0.6 ) * 0.5;
		this.overcastLevel = MathUtils.smoothstep( cover, 0.55, 0.95 );
		this.sky.overcast.value = this.overcastLevel;
		this.clouds.driftSpeed = Math.max( 1.5, wind * 1.8 + 2 );
		this.haze.density.value = HAZE_BASE * ( 0.6 + ( ( s.haze ?? 22 ) / 100 ) * 2.5 ) * ( 1 + this.rainLevel * 2.2 ) * ( 1 + cover * 0.25 );

	}

	applySun() {

		const dir = this._sun;
		this.atmosphere.sunDir.value.copy( dir );
		const night = MathUtils.smoothstep( - dir.y, 0.02, 0.18 );
		G.night.value = night;
		this.sky.starIntensity.value = night;
		const moon = new Vector3( - dir.x, Math.abs( dir.y ) * 0.8 + 0.25, - dir.z ).normalize();
		this.sky.moonDir.value.copy( moon );
		G.sunDir.value.copy( dir.y > - 0.07 ? dir : moon );

	}

	applyAtmosphereReadback() {

		const a = this.atmosphere;
		if ( ! a.sunTransmittance ) return;
		const sunTrue = a.sunDir.value;
		const sunUp = sunTrue.y > - 0.07;
		const T = a.sunTransmittance;
		const horizonFade = MathUtils.smoothstep( sunTrue.y, - 0.03, 0.02 );
		const direct = ( 1 - this.rainLevel * 0.55 ) * ( 1 - ( this.overcastLevel || 0 ) * 0.97 );
		if ( sunUp ) _color.setRGB( T[ 0 ], T[ 1 ], T[ 2 ] ).multiplyScalar( SUN_ILLUMINANCE * horizonFade * direct );
		else _color.setRGB( 0.6, 0.7, 1.0 ).multiplyScalar( 0.2 * G.night.value );
		G.sunColor.value.copy( _color );
		const irr = a.skyIrradiance;
		const nightAmb = 0.018 * G.night.value;
		const oc = this.overcastLevel || 0;
		// a full cloud deck passes about a quarter of the sun's light, spread evenly; the tops catch a low sun longer than the ground
		const through = Math.pow( Math.max( 0, T[ 0 ] * 0.2126 + T[ 1 ] * 0.7152 + T[ 2 ] * 0.0722 ), 0.6 ) * Math.max( 0, sunTrue.y + 0.05 );
		this.sky.deckLight.value = SUN_ILLUMINANCE * 0.25 / Math.PI * through * ( 1 - this.rainLevel * 0.5 );
		const lumI = irr[ 0 ] * 0.2126 + irr[ 1 ] * 0.7152 + irr[ 2 ] * 0.0722;
		const low = 1 + 1.4 * MathUtils.smoothstep( - sunTrue.y, - 0.12, 0.06 ) * ( 1 - oc );
		G.skyIrradiance.value.setRGB( MathUtils.lerp( irr[ 0 ] * low, lumI * 1.5, oc ) + nightAmb * 0.6, MathUtils.lerp( irr[ 1 ] * low, lumI * 1.55, oc ) + nightAmb * 0.7, MathUtils.lerp( irr[ 2 ] * low, lumI * 1.62, oc ) + nightAmb );
		const lumH = ( a.horizon[ 0 ] * 0.2126 + a.horizon[ 1 ] * 0.7152 + a.horizon[ 2 ] * 0.0722 ) * 0.5;
		G.horizonColor.value.setRGB( MathUtils.lerp( a.horizon[ 0 ], lumH, oc ), MathUtils.lerp( a.horizon[ 1 ], lumH, oc ), MathUtils.lerp( a.horizon[ 2 ], lumH * 1.04, oc ) );

	}

	// one frame; v: the render() arguments
	step( dt, v ) {

		const cam = this.camera;
		const o = v.origin || [ 0, 0, 0 ];
		this.setWeather( v.s, v.wind ?? 2 );
		const e = up( v.eye, o ), t = up( v.target, o );
		const u = v.up ? ( Array.isArray( v.up ) ? v.up : [ v.up.x, v.up.y, v.up.z ] ) : [ 0, 0, 1 ];
		_c.set( t[ 0 ] - e[ 0 ], t[ 1 ] - e[ 1 ], t[ 2 ] - e[ 2 ] ).normalize();
		const turned = this._look.dot( _c ) < 0.9;
		this._look.copy( _c );
		const cut = turned || this._eye.distanceToSquared( _c.set( e[ 0 ], e[ 1 ], e[ 2 ] ) ) > 9;
		this._eye.set( e[ 0 ], e[ 1 ], e[ 2 ] );
		cam.position.set( e[ 0 ], e[ 1 ], e[ 2 ] );
		cam.up.set( u[ 0 ], u[ 2 ], - u[ 1 ] );
		cam.lookAt( t[ 0 ], t[ 1 ], t[ 2 ] );
		const fov = MathUtils.radToDeg( v.fov || 0.55 );
		const near = v.near || 0.03;
		if ( Math.abs( cam.fov - fov ) > 1e-6 || cam.near !== near ) { cam.fov = fov; cam.near = near; cam.updateProjectionMatrix(); }

		GPU.beginFrame();
		FrameUniforms.fields.frameIndex.value = GPU.frame;
		G.dt.value = dt;
		G.time.value += dt;
		this.time += dt;
		this.wet += ( this.rainLevel - this.wet ) * ( 1 - Math.exp( - dt / ( this.rainLevel > this.wet ? 25 : 240 ) ) );
		this.terrain.params.wet.value = this.wet;

		this.applySun();
		this.atmosphere.update( dt, cam.position.y );
		this.applyAtmosphereReadback();
		this.clouds.update( dt, cam );
		this.environment.update( dt );
		// the lamps come on as the sun nears the horizon
		const high = this.atmosphere.sunDir.value.y, dusk = 1 - MathUtils.smoothstep( high, - 0.05, 0.05 );
		// blue hour: the sun is gone and the moon is not up yet
		const blue = MathUtils.smoothstep( - high, 0.01, 0.06 ) * ( 1 - G.night.value );
		const lamp = 0.6 * dusk * ( 1 - 0.5 * blue );
		this.items.lamp = lamp;
		if ( this.baked ) this.baked.update( G.sunDir.value, G.sunColor.value, lamp );
		cam.updateMatrixWorld( true );
		this.items.update( v.list || [], o );
		this.terrain.update( cam );
		this.vegetation.update( dt, cam );
		this.rain.intensity = this.rain.intensity + ( this.rainLevel - this.rain.intensity ) * ( 1 - Math.exp( - dt / 3 ) );
		this.rain.update( dt, cam );
		this.post.lens.update( dt, false, this.rain.intensity );
		// a camera left open longer for blue hour, a little less once it is night
		G.exposure.value = this.exposure * ( 1 + dusk * MathUtils.lerp( 1.5, 0.5, G.night.value ) + 3 * blue );

		cam.updateMatrixWorld();
		if ( cut ) { this.post.resetHistory(); resetCameraVelocity(); }
		updateCameraVelocity( cam );
		if ( this.post.flare ) {

			this.post.flare.setDepthHeight( this.sceneRenderer.sceneRT.height );
			this.post.flare.update( cam, dt, { aboveWater: true } );

		}

		if ( this.post.aaMode !== 'taa' ) this.post.aaMode = 'taa';
		this.post.beginFrame();
		this.underwater.updateCamera( cam );
		this.shadows.render( this.scene, this.engine.meshRenderer, this.shadows.update( cam, G.sunDir.value ) );
		this.sceneRenderer.render();
		if ( this.post.flare ) this.post.flare.kernel.dispatch( 1 );
		this.post.render();
		this.post.endFrame();
		GPU.submit();
		this.adapt( dt );

	}

	adapt( dt ) {

		const q = this.quality;
		this._frameMs = this._frameMs * 0.92 + dt * 1000 * 0.08;
		if ( ! q.auto ) return;
		const now = performance.now();
		if ( this._frameMs > 19 ) { this._slow ++; this._fast = 0; } else if ( this._frameMs < 17.6 ) { this._fast ++; this._slow = 0; } else { this._slow = 0; this._fast = 0; }
		if ( this._slow > 45 && q.scale > 0.5 ) {

			this._failScale = q.scale; this._failAt = now;
			this.setRenderScale( q.scale - 0.05 ); this._slow = 0;

		} else if ( this._fast > 60 && q.scale < 1 ) {

			this._fast = 0;
			const next = q.scale + 0.05;
			if ( this._failScale && next >= this._failScale - 1e-6 && now - this._failAt < 30000 ) return;
			this.setRenderScale( next );

		}

	}

	setRenderScale( v ) {

		const scale = MathUtils.clamp( Math.round( v * 20 ) / 20, 0.5, 1 );
		this.quality.scale = scale;
		this.post.setScale( scale );
		// Changing the cloud buffer discards its temporal history. Keep it stable
		// while the scene adapts to frame rate, with a separate pixel budget.
		this.clouds.resolutionScale = Math.min( 1, Math.sqrt( 1100000 / ( this.engine.width * this.engine.height ) ) );

	}

	close() {

		GPU.context?.unconfigure();
		GPU.device?.destroy();

	}

	render( v ) {

		if ( GPU.failure ) throw GPU.failure;

		const c = this.canvas;
		const now = performance.now();
		const dt = this._last ? Math.min( 0.1, ( now - this._last ) / 1000 ) : 1 / 60;
		this._last = now;
		if ( c.clientWidth !== this.engine.cssWidth || c.clientHeight !== this.engine.cssHeight ) this.engine.resize();
		this.step( dt, v );
	}

	hasColor() {

		return checkOutput( GPU );

	}

}

const _c = new Vector3();
