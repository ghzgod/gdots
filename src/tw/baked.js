import { Texture, StorageBuffer } from './engine/gpu/Texture.js';
import { ShaderModule, UniformBlock } from './engine/gpu/Shader.js';
import { ComputeKernel } from './engine/gpu/Compute.js';
import { commonModule } from './engine/render/wgsl/common.js';
import { surfaceModule } from './engine/render/wgsl/lighting.js';
import { SceneLighting } from './field/materials/SceneLighting.js';
import { SIZE } from '../atlas.js';
import { lightMix } from '../baked.js';

// Baked light in the WebGPU renderer. The house reads its light map (bakedLight); grass, ground, pots and trees read
// a 3D grid of open sky around the house through the ambient hook, and the lamps' glow through the local light hook.
// Values are irradiance / PI, like hookEnvDiffuse. The sky's five parts come from the live environment probe.

const BANDS = 16;
const f = ( v ) => Number( v ).toFixed( 6 );

export class BakedLight {

	constructor( baked ) {

		this.baked = baked;
		const { M, info } = baked;
		this.live = new Float32Array( M * 4 );
		this.liveBuffer = new StorageBuffer( { label: 'bakedLive', count: M, type: 'vec4f' } );
		this.mixBuffer = new StorageBuffer( { label: 'bakedMix', count: M, type: 'vec4f' } );
		const sky = new Float32Array( M * 5 * 4 );
		for ( let m = 0; m < M; m ++ ) for ( let j = 0; j < 5; j ++ ) for ( let k = 0; k < 3; k ++ ) sky[ ( m * 5 + j ) * 4 + k ] = info.mix[ m ][ j * 3 + k ];
		const planes = new Uint8Array( SIZE * SIZE * 4 * baked.layers.length );
		baked.layers.forEach( ( l, i ) => planes.set( l, i * SIZE * SIZE * 4 ) );
		this.planes = new Texture( { label: 'bakedPlanes', width: SIZE, height: SIZE, depth: baked.layers.length, dimension: '2d-array', format: 'rgba8unorm', usage: [ 'sample', 'copyDst' ], data: planes } );
		// the light map for this moment, worked out once here instead of at every pixel of the house
		this.map = new Texture( { label: 'bakedMap', width: SIZE, height: SIZE, format: 'rgba16float', usage: [ 'sample', 'storage' ] } );
		const block = ( label, grid, data ) => new Texture( { label, width: grid.dim[ 0 ], height: grid.dim[ 1 ], depth: grid.dim[ 2 ], dimension: '3d', format: 'rgba8unorm', usage: [ 'sample', 'copyDst' ], data } );
		this.volume = block( 'bakedVolume', info.grid, baked.volume );
		this.glow = block( 'bakedGlow', info.glow, baked.glow );
		this.params = new UniformBlock( 'BakedParams', { lamp: [ 'f32', 0 ] }, { label: 'baked' } );
		baked.layers = baked.volume = baked.glow = null;

		// radiance of each part of the sky from the probe's 9 numbers, scaled so open ground gets exactly the probe's light
		this.kernel = new ComputeKernel( {
			label: 'Baked light mix',
			modules: [ commonModule, SceneLighting.hooks.envDiffuse ],
			bindings: {
				bakedSky: { storage: new StorageBuffer( { label: 'bakedSky', count: M * 5, type: 'vec4f', data: sky } ), access: 'read', type: 'vec4f' },
				bakedLive: { storage: this.liveBuffer, access: 'read', type: 'vec4f' },
				bakedOut: { storage: this.mixBuffer, access: 'read_write', type: 'vec4f' },
			},
			workgroupSize: [ 1, 1, 1 ],
			code: /* wgsl */`
fn skyAt( d: vec3f ) -> vec3f {
	// hookEnvDiffuse is the sky blurred over a hemisphere; three samples sharpen it back toward plain radiance
	let up = hookEnvDiffuse( vec3f( 0.0, 1.0, 0.0 ) );
	let a = hookEnvDiffuse( d ); let b = hookEnvDiffuse( - d );
	return max( ( a + b ) * 0.5 + ( a - b ) * 0.75, up * 0.12 );
}
@compute @workgroup_size( 1, 1, 1 )
fn main() {
	var L = array<vec3f, 5>(
		skyAt( vec3f( 0.0, 1.0, 0.0 ) ),
		skyAt( vec3f( 0.82, 0.57, 0.0 ) ), skyAt( vec3f( 0.0, 0.57, -0.82 ) ),
		skyAt( vec3f( -0.82, 0.57, 0.0 ) ), skyAt( vec3f( 0.0, 0.57, 0.82 ) ) );
	var open = vec3f( 0.0 );
	var share = array<f32, 5>( ${ info.open.map( f ).join( ', ' ) } );
	for ( var j = 0; j < 5; j ++ ) { open += L[ j ] * share[ j ]; }
	let fit = hookEnvDiffuse( vec3f( 0.0, 1.0, 0.0 ) ) / max( open, vec3f( 1e-6 ) );
	for ( var m = 0; m < ${ M }; m ++ ) {
		var c = bakedLive[ m ].rgb;
		for ( var j = 0; j < 5; j ++ ) { c += L[ j ] * fit * bakedSky[ m * 5 + j ].rgb; }
		bakedOut[ m ] = vec4f( c, 0.0 );
	}
}
`,
		} );

		this.rows = new UniformBlock( 'BakedRows', { first: [ 'u32', 0 ] }, { label: 'bakedRows' } );
		this.resolve = new ComputeKernel( {
			label: 'Baked light map',
			bindings: {
				bakedRows: { uniform: this.rows },
				bakedMix: { storage: this.mixBuffer, access: 'read', type: 'vec4f' },
				bakedPlanes: { texture: this.planes, viewDimension: '2d-array' },
				bakedMapOut: { storageTexture: this.map, access: 'write' },
			},
			workgroupSize: [ 16, 16, 1 ],
			code: /* wgsl */`
@compute @workgroup_size( WG_X, WG_Y, WG_Z )
fn main( @builtin( global_invocation_id ) id: vec3u ) {
	let at = vec2u( id.x, id.y + bakedRows.first );
	var sum = vec3f( 0.0 );
${ Array.from( { length: M / 4 }, ( _, i ) => `	{ var c = textureLoad( bakedPlanes, at, ${ i }, 0 ); c *= c;
	sum += c.x * bakedMix[ ${ i * 4 } ].rgb + c.y * bakedMix[ ${ i * 4 + 1 } ].rgb + c.z * bakedMix[ ${ i * 4 + 2 } ].rgb + c.w * bakedMix[ ${ i * 4 + 3 } ].rgb; }` ).join( '\n' ) }
	textureStore( bakedMapOut, at, vec4f( max( sum, vec3f( 0.0 ) ), 1.0 ) );
}
`,
		} );
		this.band = 0;
		this.last = null;

		const { low, cell, dim } = info.grid, g = info.glow;
		const size = dim.map( ( n ) => n * cell );
		this.module = new ShaderModule( {
			name: 'baked',
			deps: [ commonModule, surfaceModule ],
			uniforms: this.params,
			uniformName: 'bakedParams',
			bindings: {
				bakedMap: { texture: this.map },
				bakedVolume: { texture: this.volume, viewDimension: '3d' },
				bakedGlow: { texture: this.glow, viewDimension: '3d' },
			},
			code: /* wgsl */`
fn bakedLight( uv: vec2f ) -> vec3f { return textureSampleLevel( bakedMap, smpLinearClamp, uv, 0.0 ).rgb; }
fn bakedAt( P: vec3f ) -> vec4f {
	// place in the grid (the app's z-up frame) and how far inside it the point is
	let q = ( vec3f( P.x, - P.z, P.y ) - vec3f( ${ low.map( f ).join( ', ' ) } ) ) / vec3f( ${ size.map( f ).join( ', ' ) } );
	let e = min( min( q.x, 1.0 - q.x ) * ${ f( size[ 0 ] ) }, min( min( q.y, 1.0 - q.y ) * ${ f( size[ 1 ] ) }, ( 1.0 - q.z ) * ${ f( size[ 2 ] ) } ) );
	return vec4f( q, smoothstep( 0.0, 3.0, e ) );
}
// light reaching P from an even sky, over the same without the house, yard and trees around it
fn hookAmbientModulation( P: vec3f, N: vec3f ) -> vec3f {
	let q = bakedAt( P + N * 0.12 );
	if ( q.w <= 0.0 ) { return vec3f( 1.0 ); }
	let v = textureSampleLevel( bakedVolume, smpLinearClamp, q.xyz, 0.0 );
	let n = vec3f( N.x, - N.z, N.y );
	let got = max( v.x + dot( ( v.yzw - 0.50196 ) * 1.6, n ), 0.02 );
	let open = 0.56 + 0.44 * n.z;
	return vec3f( mix( 1.0, clamp( got / max( open, 0.12 ), 0.03, 1.15 ), q.w ) );
}
fn hookLocalLights( s: Surface, P: vec3f, N: vec3f, V: vec3f, acc: ptr<function, LightAccum> ) {
	if ( bakedParams.lamp <= 0.0 || s.baked.a > 0.5 ) { return; }
	let q = bakedAt( P + N * 0.2 );
	if ( q.w <= 0.0 ) { return; }
	let g = textureSampleLevel( bakedGlow, smpLinearClamp, q.xyz, 0.0 ).rgb;
	( *acc ).directDiffuse += s.albedo * g * g * ( ${ f( g.top ) } * bakedParams.lamp * q.w );
}
`,
		} );
		SceneLighting.set( 'ambientModulation', this.module );
		SceneLighting.set( 'localLights', this.module );

	}

	// sun: direction toward the key light, y-up; color: its irradiance; lamp: 0 by day to 1 after dark
	update( sun, color, lamp ) {

		lightMix( this.baked, [ sun.x, - sun.z, sun.y ], [ color.r, color.g, color.b ], lamp, this.live );
		this.liveBuffer.write( this.live );
		this.params.fields.lamp.value = lamp;
		this.kernel.dispatch( 1 );

		// a slow sky refreshes one band of the map per frame; a jump in time redraws all of it at once
		const now = [ sun.x, sun.y, sun.z, color.r, color.g, color.b, lamp ], size = Math.max( color.r, color.g, color.b, 1e-6 );
		const jump = ! this.last || now.some( ( v, i ) => Math.abs( v - this.last[ i ] ) > ( i > 2 && i < 6 ? size * 0.004 : 0.002 ) );
		if ( jump ) { this.last = now; this.whole = 3; }
		const all = this.whole > 0, rows = all ? SIZE : SIZE / BANDS;
		if ( all ) this.whole --;
		this.rows.fields.first.value = all ? 0 : this.band * rows;
		this.band = ( this.band + 1 ) % BANDS;
		this.resolve.dispatch( [ SIZE / 16, rows / 16, 1 ] );

	}

}
