
//module.exports = function () {

	self.onmessage = function( event ) {

		try {

		var i, pattern, pattern2, result, nV, numV, numP;
        var data = event.data;
		var payload = {};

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

			var j = 0;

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

				postMessage( { error : "POINT_DATA count (" + result[1] + ") does not match POINTS count (" + numV + ")" } );
				return;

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

		// Transfer the buffers to the main thread (zero-copy) instead of
		// cloning them.
		var transfer = [ positions.buffer, indices.buffer ];
		if ( payload.pointData ) transfer.push( payload.pointData.buffer );

		postMessage(payload, transfer);

		} catch ( e ) {

			postMessage( { error : e && e.message ? e.message : String( e ) } );

		}

	}
//}
