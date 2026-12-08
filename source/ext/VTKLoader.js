/**
 * Loader for VTK encoded models
 *
 * @author mrdoob / http://mrdoob.com/
 * @author alteredq / http://alteredqualia.com/
 */

const workers = [];


class Model extends THREE.BufferGeometry {

	constructor ( data ) {

		super();
		var indices = data.indices,
		positions = data.positions,
		normals = data.normals;

		var uvs, colors;

		var uvMaps = data.uvMaps;

		if ( uvMaps !== undefined && uvMaps.length > 0 ) {

			uvs = uvMaps[ 0 ].uv;

		}

		var attrMaps = data.attrMaps;

		if ( attrMaps !== undefined && attrMaps.length > 0 && attrMaps[ 0 ].name === 'Color' ) {

			colors = attrMaps[ 0 ].attr;

		}

		this.setIndex( new THREE.BufferAttribute( indices, 1 ) );
		this.setAttribute( 'position', new THREE.BufferAttribute( positions, 3 ) );

		if ( normals !== undefined ) {

			this.setAttribute( 'normal', new THREE.BufferAttribute( normals, 3 ) );

		}

		if ( uvs !== undefined ) {

			this.setAttribute( 'uv', new THREE.BufferAttribute( uvs, 2 ) );

		}

		if ( colors !== undefined ) {

			this.setAttribute( 'color', new THREE.BufferAttribute( colors, 4 ) );

		}

	}

}


class VTKLoader extends THREE.Loader {

	constructor( showStatus )  {

		super( showStatus );

	}

	createWorker() {

		const manager = qx.util.ResourceManager.getInstance();
		const url = manager.toUri( "desk/workers/VTKWorker.js");
		return new Worker( url );

	}


// Load VTK models
//	- parameters
//		- url (required)
//		- callback (required)
	load ( url, callback, parameters ) {

		parameters = parameters || {};

		var scope = this;

		var offsets = parameters.offsets !== undefined ? parameters.offsets : [ 0 ];

		var xhr = new XMLHttpRequest(),
			callbackProgress = null;

		var length = 0;

		xhr.onreadystatechange = function() {

			if ( xhr.readyState === 4 ) {

				if ( xhr.status === 200 || xhr.status === 0 ) {

					var s = Date.now();

					if ( parameters.useWorker != false ) {

						var worker = workers.shift() || scope.createWorker();

						worker.onmessage = function( event ) {

							if ( event.data && event.data.error ) {

								console.error( "VTK loader error: " + event.data.error );
								worker.terminate();
								return;

							}

							var e1 = Date.now();
	//						console.log( "VTK data parse time [worker]: " + (e1-s) + " ms" );

							scope.createModel( event.data, callback );

							var e = Date.now();
	//						console.log( "model load time [worker]: " + (e-e1) + " ms, total: " + (e-s));

							workers.push(worker);

						};

						worker.postMessage(xhr.responseText);

					} else {

						scope.createModel(scope.parse(xhr.response), callback);

					}

				} else {

					console.error( "Couldn't load [" + url + "] [" + xhr.status + "]" );

				}

			} else if ( xhr.readyState === 3 ) {

				if ( callbackProgress ) {

					if ( length === 0 ) {

						length = xhr.getResponseHeader( "Content-Length" );

					}

					callbackProgress( { total: length, loaded: xhr.responseText.length } );

				}

			} else if ( xhr.readyState === 2 ) {

				//length = xhr.getResponseHeader( "Content-Length" );

			}

		}

		xhr.open( "GET", url, true );

		xhr.send( null );

	}

	createModel( data, callback ) {


		var geometry = new Model( data );

		// compute vertex normals if not present in the model
		if ( geometry.attributes[ "normal" ] === undefined ) {

			geometry.computeVertexNormals();

		}

		if (data.pointData) {

			geometry.userData = {pointData : data.pointData};

			// Expose the scalar as a real geometry attribute (e.g. "Distance")
			// so it can be consumed like a regular vertex attribute.
			if (data.pointDataName) {

				geometry.setAttribute( data.pointDataName, new THREE.BufferAttribute( data.pointData, 1 ) );

			}

		}

		callback( geometry );

	}

	// NOTE: this is the non-worker fallback. It must produce exactly the same
	// payload as the worker (source/ext/VTKWorker.js) so both paths load
	// identically: same positions, same offset-derived indices, same point
	// data. Normals/bounding box are intentionally NOT computed here — the
	// worker does not either; createModel() below takes care of them as before.
	parse( data ) {

		var payload = {};

		var i, pattern, pattern2, result, nV, numV, numP;

		pattern = /POINTS[\s]+([\d]+)/g;
		result = pattern.exec( data );
		numV = parseInt(result[1], 10);
		// float/int  float/int  float/int
		pattern2 = /([\+|\-]?[\d]+[\.]?[\d|\-|e]*)[ ]+([\+|\-]?[\d]+[\.]?[\d|\-|e]*)[ ]+([\+|\-]?[\d]+[\.]?[\d|\-|e]*)/g;
		pattern2.lastIndex = pattern.lastIndex;

		var positions = payload.positions = new Float32Array( numV * 3 );

		nV = numV;
		i = 0;

		while ( nV--) {

			result = pattern2.exec( data );
			positions[i++] = parseFloat( result[ 1 ] );
			positions[i++] = parseFloat( result[ 2 ] );
			positions[i++] = parseFloat( result[ 3 ] );

		}

		pattern = /POLYGONS[\s]+([\d]+)[\s]([\d]+)/g;
		result = pattern.exec( data );
		numP = parseInt(result[1], 10);
		var size = parseInt(result[2], 10);
		var polygonsEnd = pattern.lastIndex;

		// Read the array of integers following a "KEYWORD <type>" line.
		// `boundary` (optional) is a character index into `data` at which the
		// section ends; the scan stops there so it never bleeds into the next
		// section when the file has fewer values than `count`.
		var readIntArray = function ( from, keyword, count, boundary ) {

			var re = new RegExp( keyword + "[\\s]+[^\\s]+", "g" );
			re.lastIndex = from;
			var m = re.exec( data );
			if ( !m ) return null;

			var values = new Uint32Array( count );
			var intRe = /-?[\d]+/g;
			intRe.lastIndex = m.index + m[ 0 ].length;
			var k = 0;

			while ( k < count ) {

				var r = intRe.exec( data );
				if ( !r ) break;
				if ( boundary !== undefined && r.index >= boundary ) break;
				values[k++] = parseInt( r[ 0 ], 10 );

			}

			return k === count ? values : values.subarray( 0, k );

		};

		// Modern ASCII format (written by recent VTK libraries, file header
		// "# vtk DataFile Version 5.x"): POLYGONS is followed by
		// "OFFSETS <type>" + integers and "CONNECTIVITY <type>" + `size` raw
		// vertex indices (no per-face count prefix). OFFSETS is a cumulative
		// list: cell i uses CONNECTIVITY[ OFFSETS[i] .. OFFSETS[i+1] - 1 ].
		// Writers disagree on whether the trailing `size` sentinel is included,
		// so clamp the last span instead of relying on the length or on `numP`.
		var connKeyword = data.indexOf( "CONNECTIVITY" );
		var offsets = readIntArray( polygonsEnd, "OFFSETS", numP + 1, connKeyword );
		var connectivity = readIntArray( polygonsEnd, "CONNECTIVITY", size );

		var indices;

		if ( offsets && offsets.length > 1 && connectivity ) {

			// Count the output triangle indices first (fan-triangulate n-gons).
			var nTri = 0;

			for ( var c = 0; c + 1 < offsets.length; c++ ) {

				var nPts = Math.min( offsets[ c + 1 ], size ) - offsets[ c ];
				if ( nPts >= 3 ) nTri += nPts - 2;

			}

			indices = payload.indices = new Uint32Array( nTri * 3 );
			var j = 0;

			for ( c = 0; c + 1 < offsets.length; c++ ) {

				nPts = Math.min( offsets[ c + 1 ], size ) - offsets[ c ];
				if ( nPts < 3 ) continue;

				var base = offsets[ c ];

				for ( var f = 1; f + 1 < nPts; f++ ) {

					indices[ j++ ] = connectivity[ base ];
					indices[ j++ ] = connectivity[ base + f ];
					indices[ j++ ] = connectivity[ base + f + 1 ];

				}

			}

		} else {

			// Legacy format ("# vtk DataFile Version 3.x"): "3 int int int" per face
			indices = payload.indices = new Uint32Array( numP * 3 );
			pattern2 = /3[ ]+([\d]+)[ ]+([\d]+)[ ]+([\d]+)/g;
			pattern2.lastIndex = polygonsEnd;

			j = 0;

			for (i = 0; i < numP; i++) {

				// ["3 1 2 3", "1", "2", "3"]
				result = pattern2.exec( data );
				indices[j++] = parseInt( result[ 1 ] );
				indices[j++] = parseInt( result[ 2 ] );
				indices[j++] = parseInt( result[ 3 ] );

			}

		}

		pattern = /POINT_DATA[\s]([\d]+)/g;
		result = pattern.exec( data );
		if (result) {

			if ( numV !== parseInt(result[1], 10)) {

				throw new Error( "VTK parse error: POINT_DATA count (" + result[1] + ") does not match POINTS count (" + numV + ")" );

			}

			pattern2 = /SCALARS[\s]([\x21-\x7E]+)[\s]([\x21-\x7E]+)/g;
			pattern2.lastIndex = pattern.lastIndex;
			result = pattern2.exec( data );

			// Honor the declared scalar precision: capture <name> and <type>
			// from `SCALARS <name> <type>`. "double" (or "float64") keeps the
			// full double-precision values; every other type is stored as
			// float32. The name is re-exposed as a geometry attribute in
			// createModel().
			var scalarName = result ? result[ 1 ] : null;
			var scalarType = result ? result[ 2 ] : null;
			var isDouble = ( scalarType === "double" || scalarType === "float64" );

			pattern =/LOOKUP_TABLE[\s][\x21-\x7E]+/;
			pattern.lastIndex = pattern2.lastIndex;
			result = pattern.exec( data );

			//pattern2 = /[\s]*([\-\+]?[0-9]*[\.]?[0-9]+)/g;
			pattern2 = /[\s]*(-?[\d.]+(?:e-?\d+)?)/g;
			pattern2.lastIndex = pattern.lastIndex;

			var pointData = isDouble ? new Float64Array( numV ) : new Float32Array( numV );

			for  (i = 0; i < numV; i++) {

				result = pattern2.exec( data );
				pointData[i] = parseFloat(result[1], 10);

			}

			payload.pointData = pointData;
			payload.pointDataName = scalarName;

		}

		return (payload);
	}

}

THREE.VTKLoader = VTKLoader;

