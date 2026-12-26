import * as THREE from '../../../engine/index.js';
import { Material } from '../../../engine/render/Material.js';
import { Texture } from '../../../engine/gpu/Texture.js';
import { generateMipmaps } from '../../../engine/gpu/Mipmaps.js';
import { mulberry32 } from '../../util/Noise.js';
import { fitTree } from './TreePresets.js';

// Real 3D trees, grown from EZ-Tree's generator (TreeGen.js, MIT, see public/credits.txt). Nothing here turns
// with the camera: every tree is a fixed mesh with a yaw of its own, bark opaque and lit, leaves alpha-tested
// cards in world space (crossed pairs up close, single cards farther out). Both cast shadows.
//
// The yard's own trees are grown one by one to the exact height, crown radius and trunk radius of yard_geo.js, so
// the rendered trunk stands where the collision circle is. Orchard and town trees share a few seeded variants per
// species, scaled per instance. Three levels of detail per mesh; as the camera moves, trees are re-binned by
// distance. Each level keeps two instance buffers: the trees in view, and all of them for the shadow maps.
//
// Instance data: iPos = ( base xyz, scale ), iDat = ( yaw, hue turn rad, brightness, horizontal stretch ).
// The bark tile is procedural. The twigs are modeled and rendered by tools/bake/leaves.py: no photographs, no
// third-party images.

const SINK = 0.03;
const NOMINAL = {
	spruce: { h: 12.5, crown: 3.4, trunk: 0.4 }, cypress: { h: 12, crown: 1.6, trunk: 0.24 }, oak: { h: 10, crown: 4.5, trunk: 0.42 },
	elm: { h: 10, crown: 4.2, trunk: 0.35 }, magnolia: { h: 6, crown: 2.8, trunk: 0.2 }, birch: { h: 7.5, crown: 2.1, trunk: 0.12 },
	walnut: { h: 9, crown: 2.8, trunk: 0.3 }, stone: { h: 4.6, crown: 1.9, trunk: 0.15 },
	// keep new species last: generic seeds use the key order
	smag: { h: 6, crown: 1.5, trunk: 0.09 },
};
const VARIANTS = 4;
export const SHADOW_LAYER = 4; // drawn into the shadow maps only
// distance (m) where level 1 and level 2 take over; yard trees keep detail longer
const LOD_NEAR = { generic: [ 32, 105 ], exact: [ 60, 170 ] };
const HYST = 1.08;

// ---------------------------------------------------------------- textures

function mkTexture( label, w, h, data, sampler ) {

	const t = new Texture( { label, width: w, height: h, format: 'rgba8unorm', mips: true, usage: [ 'sample', 'copyDst' ], sampler, data } );
	t.getGPU();
	generateMipmaps( t );
	return t;

}

// tileable value noise, f in 0..1
function tnoise( x, y, px, py, seed ) {

	const x0 = Math.floor( x ), y0 = Math.floor( y );
	const fx = x - x0, fy = y - y0;
	const h = ( i, j ) => { i = ( ( i % px ) + px ) % px; j = ( ( j % py ) + py ) % py; const s = Math.sin( i * 127.1 + j * 311.7 + seed * 74.7 ) * 43758.5453; return s - Math.floor( s ); };
	const sx = fx * fx * ( 3 - 2 * fx ), sy = fy * fy * ( 3 - 2 * fy );
	const a = h( x0, y0 ), b = h( x0 + 1, y0 ), c = h( x0, y0 + 1 ), d = h( x0 + 1, y0 + 1 );
	return ( a + ( b - a ) * sx ) + ( ( c + ( d - c ) * sx ) - ( a + ( b - a ) * sx ) ) * sy;

}

// bark tile: R = furrowed bark shade, G = birch lenticel marks (1 = dark mark), B and A = the way the furrows lean
function barkTexture() {

	const S = 256, d = new Uint8Array( S * S * 4 ), high = new Float32Array( S * S );
	for ( let y = 0; y < S; y ++ ) for ( let x = 0; x < S; x ++ ) {

		const u = x / S, v = y / S, i = y * S + x;
		const bend = tnoise( u * 6, v * 4, 6, 4, 5 ) * 0.9 + tnoise( u * 14, v * 9, 14, 9, 6 ) * 0.35;
		// ridges run up the trunk, split and meet; cross cracks break them into plates
		const ridge = Math.abs( Math.sin( ( u * 9 + bend ) * Math.PI ) ), crack = Math.abs( tnoise( u * 9, v * 14, 9, 14, 7 ) - 0.5 ) * 2;
		const plate = Math.min( 1, ridge * 1.7 ) * ( 0.62 + 0.38 * Math.min( 1, crack * 4 ) );
		const grain = 0.6 * tnoise( u * 40, v * 12, 40, 12, 2 ) + 0.4 * tnoise( u * 90, v * 60, 90, 60, 3 );
		high[ i ] = 0.72 * plate + 0.28 * grain;
		d[ i * 4 ] = Math.round( 255 * Math.min( 1, 0.12 + 0.62 * plate * ( 0.7 + 0.3 * tnoise( u * 5, v * 3, 5, 3, 1 ) ) + 0.3 * grain ) );
		const cell = tnoise( u * 3, v * 12, 3, 12, 9 ), dash = tnoise( u * 24, v * 12, 24, 12, 4 );
		d[ i * 4 + 1 ] = cell > 0.62 && dash > 0.35 ? 255 : 0;

	}

	const at = ( x, y ) => high[ ( ( y + S ) % S ) * S + ( x + S ) % S ], lean = ( a ) => Math.round( 127.5 + 127.5 * Math.max( - 1, Math.min( 1, a * 3 ) ) );
	for ( let y = 0; y < S; y ++ ) for ( let x = 0; x < S; x ++ ) {

		const o = ( y * S + x ) * 4;
		d[ o + 2 ] = lean( at( x - 1, y ) - at( x + 1, y ) );
		d[ o + 3 ] = lean( at( x, y - 1 ) - at( x, y + 1 ) );

	}

	return mkTexture( 'treeBark', S, S, d, 'linearRepeat' );

}

// twig sheet, 3 x 2 cells of 512 px (tools/bake/leaves.py): spruce, oak, elm and walnut, magnolia, birch, stone fruit.
// Red = shade tinted per tree, green and blue = the way each leaf leans, alpha = leaf or gap.
const C = 512, COLS = 3, ROWS = 2;
let _twigs = null;
export async function loadTwigs( base = './' ) {

	const answer = await fetch( base + 'field/trees/twigs.webp' );
	if ( ! answer.ok ) throw new Error( 'twigs.webp' );
	const image = await createImageBitmap( await answer.blob(), { colorSpaceConversion: 'none' } );
	const w = C * COLS, h = C * ROWS, g = new OffscreenCanvas( w, h * 4 ).getContext( '2d', { willReadFrequently: true } );
	g.drawImage( image, 0, 0 );
	image.close();
	const d = g.getImageData( 0, 0, w, h * 4 ).data, out = new Uint8Array( w * h * 4 );
	for ( let i = 0; i < w * h; i ++ ) for ( let k = 0; k < 4; k ++ ) out[ i * 4 + k ] = d[ ( i + k * w * h ) * 4 ];
	_twigs = out;

}

function leafTexture() {

	const t = mkTexture( 'treeLeaves', C * COLS, C * ROWS, _twigs, 'linearClamp' );
	_twigs = null;
	return t;

}

// ---------------------------------------------------------------- materials

const f = ( n ) => n.toFixed( 6 );
const VERT = /* wgsl */`
	let iPos = v.iPos;
	let iDat = v.iDat;
	let sc = iPos.w;
	let cy = cos( iDat.x );
	let sy = sin( iDat.x );
	let p = v.position;
	let lp = vec3f( p.x * iDat.w, p.y, p.z * iDat.w ) * sc;
	let ph = iPos.x * 0.37 + iPos.z * 0.53;
	let rp = vec3f( lp.x * cy + lp.z * sy, lp.y - ${ f( SINK ) }, - lp.x * sy + lp.z * cy );
	let nn = v.normal;
	v.useWorld = true;
	let rest = iPos.xyz + rp;
	v.worldPos = rest;
	if ( frame.windSpeed > 0.0 ) {
		// Bark and leaves share one bend field. Roots stay fixed and the crown
		// deflects more than the trunk. Limit the bend in very strong gusts.
		let h = max( rp.y, 0.0 );
		let flex = h * h / ( h + 6.0 );
		let wind = frame.windSpeed / ( frame.windSpeed + 6.0 );
		let dir = vec3f( frame.windDir.x, 0.0, frame.windDir.y );
		let side = vec3f( -dir.z, 0.0, dir.x );
		// Evaluate two instants for motion vectors so temporal filtering follows the leaves.
		let t = vec2f( frame.time, frame.time - frame.dt );
		let bend = sin( t * 1.53 + vec2f( ph ) );
		let twist = sin( t * 2.07 + vec2f( ph * 1.7 ) );
		let tips = sin( t * 7.3 + vec2f( dot( rest, vec3f( 2.1, 1.5, 1.7 ) ) ) );
		let along = wind * flex * ( vec2f( 0.069 * wind ) + 0.044 * bend + 0.009 * tips );
		let across = wind * flex * ( 0.018 * twist + 0.005 * tips );
		v.worldPos = rest + dir * along.x + side * across.x;
		v.prevWorldPos = rest + dir * along.y + side * across.y;
	}
	v.worldNormal = normalize( vec3f( nn.x * cy + nn.z * sy, nn.y, - nn.x * sy + nn.z * cy ) );
	o.vI = vec4f( iDat.y, iDat.z, ph, 0.0 );`;

const HUE = /* wgsl */`
	let k = vec3f( 0.57735 );
	let ca = cos( in.vs.vI.x );
	let sa = sin( in.vs.vI.x );`;

let _mats = null;
function materials() {

	if ( _mats ) return _mats;
	const bark = barkTexture(), leaf = leafTexture();
	const common = { attributes: { iPos: 'vec4f', iDat: 'vec4f' }, varyings: { vI: 'vec4f' }, vertexColors: true };
	const barkOf = ( birch ) => new Material( {
		...common, name: birch ? 'mesh-tree-birch' : 'mesh-tree-bark', textures: { treeBark: { texture: bark } }, roughness: 0.95,
		vertex: VERT,
		surface: /* wgsl */`
	let b = textureSample( treeBark, smpLinearRepeat, in.uv );
	${ birch
		? 's.albedo = in.color.rgb * ( 0.8 + 0.25 * b.r ) * mix( 1.0, 0.12, b.g ) * in.vs.vI.y;'
		: 's.albedo = in.color.rgb * ( 0.35 + 0.95 * b.r ) * in.vs.vI.y;' }
	s.roughness = 0.95;
	let ex = dpdx( in.P ); let ey = dpdy( in.P );
	let ux = dpdx( in.uv ); let uy = dpdy( in.uv );
	let turn = sign( ux.x * uy.y - ux.y * uy.x );
	let tu = ( ex * uy.y - ey * ux.y ) * turn;
	let tv = ( ey * ux.x - ex * uy.x ) * turn;
	let lean = ( b.ba * 2.0 - 1.0 ) * ${ birch ? '0.25' : '0.9' };
	s.normal = normalize( normalize( in.vs.normal ) + tu / max( length( tu ), 1e-9 ) * lean.x + tv / max( length( tv ), 1e-9 ) * lean.y );`,
	} );
	const barkM = barkOf( false ), birchM = barkOf( true );
	// Far away a leaf is smaller than a pixel and the averaged gap mask turns solid. Past that point each pixel keeps
	// its share of leaf by chance, so a crown stays airy; the temporal filter smooths the choice.
	const KEEP = /* wgsl */`
	let grainPx = max( length( dpdx( in.uv ) * vec2f( 1536.0, 1024.0 ) ), length( dpdy( in.uv ) * vec2f( 1536.0, 1024.0 ) ) );
	let keepAt = mix( 0.36, 0.12 + 0.62 * interleavedGradientNoise( in.pixel + 5.588 * f32( u32( frame.frameIndex ) % 8u ) ), smoothstep( 2.0, 7.0, grainPx ) );`;
	const leafM = new Material( {
		...common, name: 'mesh-tree-leaves', textures: { treeLeaves: { texture: leaf } }, side: 'double', alphaTest: 0.02, roughness: 0.6,
		vertex: VERT,
		surface: /* wgsl */`
	let t = textureSample( treeLeaves, smpLinearClamp, in.uv );${ KEEP }
	s.alpha = select( 0.0, 1.0, t.a > keepAt );
	// every leaf leans its own way within the rounded crown
	let ex = dpdx( in.P ); let ey = dpdy( in.P );
	let ux = dpdx( in.uv ); let uy = dpdy( in.uv );
	let det = ux.x * uy.y - ux.y * uy.x;
	let tu = ( ex * uy.y - ey * ux.y ) * sign( det );
	let tv = ( ey * ux.x - ex * uy.x ) * sign( det );
	let lean = ( t.gb * 2.0 - 1.0 ) * ( 1.0 - smoothstep( 3.0, 9.0, grainPx ) );
	s.normal = normalize( normalize( in.vs.normal ) + tu / max( length( tu ), 1e-9 ) * lean.x * 0.9 - tv / max( length( tv ), 1e-9 ) * lean.y * 0.9 );
	if ( t.a <= keepAt ) { discard; }${ HUE }
	var c = in.color.rgb * ( 0.25 + 0.85 * t.r );
	c = c * ca + cross( k, c ) * sa + k * dot( k, c ) * ( 1.0 - ca );
	s.albedo = max( c, vec3f( 0.0 ) ) * in.vs.vI.y;
	// the magnolia's thick waxy leaf (cell 3: x < 1/3, lower row) is glossier, and little light comes through it
	let waxy = select( 0.0, 1.0, in.uv.x < 0.334 && in.uv.y > 0.5 );
	s.roughness = mix( 0.58, 0.4, waxy );
	s.specularIntensity = mix( 0.2, 0.45, waxy );
	s.translucency = s.albedo * vec3f( 0.42, 0.5, 0.2 ) * mix( 1.0, 0.2, waxy );`,
		shadow: /* wgsl */`
	return textureSample( treeLeaves, smpLinearClamp, in.uv ).a > 0.34;`,
	} );
	_mats = { bark: barkM, birch: birchM, leaf: leafM };
	return _mats;

}

// ---------------------------------------------------------------- geometry and instance buffers

function geoOf( g ) {

	return { position: new THREE.BufferAttribute( g.pos, 3 ), normal: new THREE.BufferAttribute( g.nor, 3 ), uv: new THREE.BufferAttribute( g.uv, 2 ), color: new THREE.BufferAttribute( g.col, 3 ), index: new THREE.BufferAttribute( g.idx, 1 ) };

}

function meshOf( parts, buf, mat, name ) {

	const geo = new THREE.BufferGeometry();
	for ( const k of [ 'position', 'normal', 'uv', 'color' ] ) geo.setAttribute( k, parts[ k ] );
	geo.setIndex( parts.index );
	geo.boundingSphere = new THREE.Sphere( new THREE.Vector3(), 1e7 );
	geo.setAttribute( 'iPos', new THREE.InterleavedBufferAttribute( buf, 4, 0 ) );
	geo.setAttribute( 'iDat', new THREE.InterleavedBufferAttribute( buf, 4, 4 ) );
	const m = new THREE.Mesh( geo, mat );
	geo.instanceCount = 0;
	m.name = name;
	m.frustumCulled = false;
	m.receiveShadow = true;
	m.matrixAutoUpdate = false;
	m.updateMatrix();
	return m;

}

const show = ( set ) => { for ( const m of set.meshes ) m.geometry.instanceCount = set.n; };

export class MeshTrees {

	constructor() {

		this.group = new THREE.Group();
		this.group.name = 'MeshTrees';
		this.group.matrixAutoUpdate = false;
		this.cache = new Map(); // key -> { lods: [ { geo parts } ], exact }
		this.groups = []; // active: { key, lod: [ { buf, bark, leaf, n } ] , members: [] }
		this.records = [];
		this._cam = new THREE.Vector3( 1e9, 0, 0 );
		this._last = new THREE.Vector3( 1e9, 0, 0 );
		this.stats = { trees: 0, groups: 0, tris: 0 };

	}

	// records: { x, y, z, h, w, sp?, conifer?, trunk?, crownBase? } ( h = height, w = crown width, meters )
	setRecords( records ) {

		for ( const g of this.groups ) for ( const l of g.lod ) this.group.remove( ...l.meshes );
		this.groups = [];
		const mats = materials();
		const rnd = mulberry32( 77 );
		const byKey = new Map();
		const n = records.length;
		this.records = records;
		this.inst = new Float32Array( n * 8 );
		this.grp = [];
		this.lodOf = new Uint8Array( n ).fill( 255 );
		for ( let i = 0; i < n; i ++ ) {

			const r = records[ i ];
			const sp = r.sp && NOMINAL[ r.sp ] ? r.sp : r.conifer ? 'spruce' : 'oak';
			const exact = r.trunk > 0;
			const key = exact ? `${ sp }|${ r.h }|${ r.w }|${ r.trunk }|${ r.x.toFixed( 2 ) }|${ r.z.toFixed( 2 ) }` : `${ sp }#${ Math.floor( rnd() * VARIANTS ) }`;
			let g = byKey.get( key );
			if ( ! g ) {

				g = { key, sp, exact, members: [] };
				byKey.set( key, g );

			}

			g.members.push( i );
			const nom = NOMINAL[ sp ];
			const crown = r.w / 2;
			let s = 1, sxz = 1;
			if ( ! exact ) { s = r.h / nom.h; sxz = Math.min( 1.4, Math.max( 0.7, crown / ( nom.crown * s ) ) ); }
			this.grp[ i ] = g;
			this.inst.set( [ r.x, r.y, r.z, s, exact ? rnd() * 6.2832 : rnd() * 6.2832, ( rnd() - 0.5 ) * 0.5, 0.85 + rnd() * 0.3, sxz ], i * 8 );

		}

		for ( const g of byKey.values() ) {

			const nom = NOMINAL[ g.sp ];
			let parts = this.cache.get( g.key );
			if ( ! parts ) {

				const first = this.records[ g.members[ 0 ] ];
				const seed = g.exact ? 100 + Math.round( first.x * 31 + first.z * 17 ) : 7 + Object.keys( NOMINAL ).indexOf( g.sp ) * 101 + Number( g.key.split( '#' )[ 1 ] ) * 13;
				const fit = g.exact ? fitTree( g.sp, { h: first.h, crown: first.w / 2, trunk: first.trunk, seed } ) : fitTree( g.sp, { h: nom.h, crown: nom.crown, trunk: nom.trunk, seed } );
				parts = fit.lods;
				this.cache.set( g.key, parts );

			}

			g.lod = parts.map( ( p, k ) => {

				const cap = g.members.length;
				const bark = geoOf( p.bark ), leaf = geoOf( p.leaf );
				// two sets over the same vertices: the trees in view, and all of them for the shadow maps ( a tree behind
				// the camera still throws its shadow forward )
				const set = ( shadow ) => {

					const buf = new THREE.InstancedInterleavedBuffer( new Float32Array( Math.max( cap, 1 ) * 8 ), 8 );
					const meshes = [];
					if ( p.bark.idx.length ) meshes.push( meshOf( bark, buf, g.sp === 'birch' ? mats.birch : mats.bark, 'tree-bark' ) );
					meshes.push( meshOf( leaf, buf, mats.leaf, 'tree-leaves' ) );
					for ( const m of meshes ) {

						m.renderOrder = 1;
						m.castShadow = shadow;
						m.shadowFrom = k;
						if ( shadow ) m.layers.set( SHADOW_LAYER );

					}

					return { buf, meshes, n: 0 };

				};

				const view = set( false ), all = set( true ), meshes = [ ...view.meshes, ...all.meshes ];
				this.group.add( ...meshes );
				return { view, all, meshes, tris: ( p.bark.idx.length + p.leaf.idx.length ) / 3 };

			} );
			this.groups.push( g );

		}

		this.stats = { trees: n, groups: this.groups.length };
		this._last.set( 1e9, 0, 0 );
		this._rebin( true );

	}

	update( camera ) {

		this._cam.setFromMatrixPosition( camera.matrixWorld );
		if ( this._cam.distanceToSquared( this._last ) >= 2.25 ) {

			this._last.copy( this._cam );
			this._rebin( false );

		}

		this._look( camera );

	}

	// the trees whose bounding ball touches the view
	_look( camera ) {

		const m = camera.matrixWorld.elements, cam = this._cam, R = this.records, inst = this.inst;
		const ty = Math.tan( camera.fov * Math.PI / 360 ), tx = ty * camera.aspect, sy = Math.hypot( 1, ty ), sx = Math.hypot( 1, tx );
		for ( const g of this.groups ) for ( const l of g.lod ) { l.view.was = l.view.n; l.view.n = 0; l.view.dirty = false; }
		for ( let i = 0; i < R.length; i ++ ) {

			const r = R[ i ], x = r.x - cam.x, y = r.y + r.h / 2 - cam.y, z = r.z - cam.z;
			const ball = Math.hypot( r.h / 2, r.w ) + 1.5;
			const ahead = - ( x * m[ 8 ] + y * m[ 9 ] + z * m[ 10 ] );
			if ( ahead < - ball ) continue;
			if ( Math.abs( x * m[ 0 ] + y * m[ 1 ] + z * m[ 2 ] ) > ahead * tx + ball * sx ) continue;
			if ( Math.abs( x * m[ 4 ] + y * m[ 5 ] + z * m[ 6 ] ) > ahead * ty + ball * sy ) continue;
			const v = this.grp[ i ].lod[ this.lodOf[ i ] ].view, o = v.n * 8, a = v.buf.array;
			// a tree is known by its place: same place in the same slot means nothing to send
			if ( a[ o ] !== inst[ i * 8 ] || a[ o + 2 ] !== inst[ i * 8 + 2 ] ) { for ( let k = 0; k < 8; k ++ ) a[ o + k ] = inst[ i * 8 + k ]; v.dirty = true; }
			v.n ++;

		}

		let tris = 0;
		for ( const g of this.groups ) for ( const l of g.lod ) {

			if ( l.view.dirty ) l.view.buf.needsUpdate = true;
			if ( l.view.n !== l.view.was ) show( l.view );
			tris += l.view.n * l.tris;

		}

		this.stats.tris = tris;

	}

	_rebin( force ) {

		const R = this.records, n = R.length, cam = this._cam, lodOf = this.lodOf, inst = this.inst;
		let changed = force;
		for ( let i = 0; i < n; i ++ ) {

			const r = R[ i ];
			const d = Math.hypot( r.x - cam.x, r.y - cam.y, r.z - cam.z );
			const th = this.grp[ i ].exact ? LOD_NEAR.exact : LOD_NEAR.generic;
			const cur = lodOf[ i ];
			let l = d < th[ 0 ] ? 0 : d < th[ 1 ] ? 1 : 2;
			// hysteresis: stay on the current level inside the margin
			if ( cur !== 255 && l !== cur ) {

				const edge = th[ Math.min( l, cur ) ];
				if ( d > edge / HYST && d < edge * HYST ) l = cur;

			}

			if ( l !== cur ) { lodOf[ i ] = l; changed = true; }

		}

		if ( ! changed ) return;
		for ( const g of this.groups ) for ( const l of g.lod ) l.all.n = 0;
		for ( let i = 0; i < n; i ++ ) {

			const l = this.grp[ i ].lod[ lodOf[ i ] ].all;
			l.buf.array.set( inst.subarray( i * 8, i * 8 + 8 ), l.n * 8 );
			l.n ++;

		}

		for ( const g of this.groups ) for ( const l of g.lod ) { l.all.buf.needsUpdate = true; show( l.all ); }

	}

	dispose() {

		for ( const g of this.groups ) for ( const l of g.lod ) { this.group.remove( ...l.meshes ); for ( const m of l.meshes ) m.geometry.dispose(); }
		this.groups = [];

	}

}
