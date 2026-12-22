/**
 * Singleton class which adds external libraries
 * @asset(desk/css/xterm.css)
 * @asset(desk/css/billboard.css)
 * @asset(dialog/*)
 * @require(qxl.dialog.Dialog)
 */

qx.Class.define( "desk.core.AddLibs",
{
	extend : qx.core.Object,

	type : "singleton",

	/**
	* Constructor
	*/
	construct : function() {

		this.base(arguments);
		if ( typeof window.setImmediate !== "function" ) {
			window.setImmediate = function ( fn, ...args ) {
				return setTimeout( fn, 0, ...args );
			};
			window.clearImmediate = function ( id ) {
				return clearTimeout( id );
			};
		}
		const manager = qx.util.ResourceManager.getInstance();
		qx.bom.Stylesheet.includeFile( manager.toUri( "desk/css/xterm.css") );
		qx.bom.Stylesheet.includeFile( manager.toUri( "desk/css/billboard.css") );
		const THREE = window.THREE = require( "three" );
		THREE.OBJLoader = require( "three/examples/jsm/loaders/OBJLoader.js" ).OBJLoader;
		THREE.PLYLoader = require( "three/examples/jsm/loaders/PLYLoader.js" ).PLYLoader;
		THREE.STLLoader = require( "three/examples/jsm/loaders/STLLoader.js" ).STLLoader;
		THREE.XYZLoader = require( "three/examples/jsm/loaders/XYZLoader.js" ).XYZLoader;
		THREE.TransformControls = require( "three/examples/jsm/controls/TransformControls.js" );
		THREE.DragControls = require( "three/examples/jsm/controls/DragControls.js" ).DragControls;
		THREE.BufferGeometryUtils = require( "three/examples/jsm/utils/BufferGeometryUtils.js" );
		THREE.DRACOLoader = require( "three/examples/jsm/loaders/DRACOLoader.js" ).DRACOLoader;

		if ( qx.core.Environment.get( "qx.application") == "desk.Application" ) {

			require( "three/../../source/ext/CTMLoader.js" );
			require( "three/../../source/ext/VTKLoader.js" );
			require( "three/../../source/ext/TrackballControls2.js" );
			require( "three/../../source/ext/mhdParse.js" );
			require( "three/../../source/ext/WebGL.js" );
			window.MHD = require( "three/../../source/ext/mhdParse.js" );

		} else {

			require( "desk-ui/source/ext/CTMLoader.js" );
			require( "desk-ui/source/ext/VTKLoader.js" );
			require( "desk-ui/source/ext/TrackballControls2.js" );
			require( "desk-ui/source/ext/mhdParse.js" );
			require( "desk-ui/source/ext/WebGL.js" );
			window.MHD = require( "desk-ui/source/ext/mhdParse.js" );
		}

		window._ = require ('lodash');
		window.async = require( "async" );

		function operativeShim( operative ) {

			const URL = desk.FileSystem.getBaseURL();
			if ( URL?.startsWith( "http" ) ) operative.setBaseURL( URL );
			else operative.setBaseURL(window.location.protocol + '//'
				+ window.location.host
				+ ( URL || window.location.pathname )
				+ '/');

		}

		const libs = [

			{ chalk : "chalk", subField : [ "chalk", "default" ] }, { events : "EventEmitter" },
			"heap", { heap : "Heap" }, { kdt : "kdTree" },
			"numeric", { "random-js" : "randomJS" }, "jstat", { "chroma-js" : "chroma", subField: "default" },
			"d3", { "billboard.js" : "c3", subField : "bb" },
			{ "billboard.js" : "bb", subField : "bb" },
			{ "operative" : "operative", shim : operativeShim }

		];

		const fieldsToIgnore = [ "subField", "shim" ];

		libs.forEach( lib => {

			let target;

			if ( typeof lib == 'string') {
				const temp = lib;
				lib = {};
				lib[ temp ] = temp;
			}

			const obj = lib;

			for ( let field of Object.keys( lib ) ) {

				if ( !fieldsToIgnore.includes( field ) ) {
					lib = field;
					target = obj[ field ];
				}

			}

			let library;

			Object.defineProperty( window, target, {

				get() {
					if ( library ) return library;
					const required = require( lib );
					if ( !library ) library = required;
					if ( obj.subField ) {
						const fields = Array.isArray( obj.subField ) ? obj.subField : [ obj.subField ];
						for ( const field of fields ) {
							if ( library && library[ field ] !== undefined ) {
								library = library[ field ];
								break;
							}
						}
					}
					if ( obj.shim ) obj.shim( library );
					return library;

				},

				set( value ) {
					library = value;
					if ( qx.core.Environment.get("qx.debug") )
						console.warn( "setting global value for lib "  + lib );
				}

			} );

		} );

	},

	members : {
		__requireAll : function () {

			require( "operative" );
			require( "chalk" );
			require( "events" );
			require( "heap" );
			require( "kdt" );
			require( "numeric" );
			require( "random-js" );
			require( "jstat" );
			require( "chroma-js" );
			require( "d3" );
			require( "billboard.js" )

		}
	}
});
