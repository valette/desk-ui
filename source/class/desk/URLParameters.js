/**
 * Singleton helper class for parsing URL parameters.
 * Thin adapter over the desk-web URLParameters singleton.
 * @ignore (require)
 */

const deskWeb = require('desk-web');

qx.Class.define("desk.URLParameters", 
{
	extend : qx.core.Object,

	type : "singleton",

	construct : function() {

		this.base(arguments);

	},

	statics : {

		parameters : deskWeb.URLParameters.parameters,

        /**
		* returns the URL provided parameter if it exists
		* e.g. : www.myadress.com/desk/?myParam=hello
		* @param name {String} parameter name
		* @return {*} the parameter value (undefined if absent)
		*/
		getParameter : function ( name ) {

			return deskWeb.URLParameters.getParameter( name );

		},

        /**
		* modify the parameters object with URL parameters when provided.
		* Can parse strings, booleans, floats and arrays.
		* @param params {Object} parameters
		*/
		parseParameters : function ( params ) {

			deskWeb.URLParameters.parseParameters( params );

			console.log( "URL parameters : " );
			console.log( params );

			if ( desk.URLParameters.getParameter( "help" ) == true )
				alert( "Current parameters: \n"
					+ Object.entries( params ).map( e => e.join( ": " ) )
						.join( '\n' ) );

		}

	}
});
