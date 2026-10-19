/**
 * Singleton helper class for file system operations : path->URL conversion, session management etc...
 * Thin adapter over the desk-web FileSystem singleton.
 * @lint ignoreDeprecated( alert )
 * @ignore ( _.* )
 * @ignore ( async.* )
 * @ignore ( require )
 */
const deskWeb = require('desk-web');

qx.Class.define("desk.FileSystem", 
{
	extend : qx.core.Object,

	type : "singleton",

	construct : function() {
		desk.core.AddPromises.getInstance();
	},

	statics : {

		/**
		* Loads a file into memory. The result is a string
		*
		* @param file {String} the file to load
		* @param options {Object} options which can be : 
		* <pre class='javascript'>
		* { <br>
		*   cache : true/false // enable/disable cache (false by default) <br>
		*   forceText : true/false // to force text output <br>
		* }
		* </pre>
		* @param callback {Function} success callback, with error and result as parameters
		* @param context {Object} optional context for the callback
		*/
		readFile : function (file, options, callback, context) {
			if (typeof options === "function") {
				context = callback;
				callback = options;
				options = {};
			}
			deskWeb.FileSystem.readFile(file, options || {}).then(
				res => callback.call(context, null, res),
				err => callback.call(context, err));
		},

		/**
		* Loads a URL into memory. The result is a string
		*
		* @param url {String} the url to load
		* @param options {Object} options which can be : 
		* <pre class='javascript'>
		* { <br>
		*   cache : true/false // enable/disable cache (false by default) <br>
		* }
		* </pre>
		* @param callback {Function} success callback, with error and result as parameters
		* @param context {Object} optional context for the callback
		*/
		readURL : function (url, options, callback, context) {
			if (typeof options === "function") {
				context = callback;
				callback = options;
				options = {};
			}
			deskWeb.FileSystem.readURL(url, options || {}).then(
				res => callback.call(context, null, res),
				err => callback.call(context, err));
		},

		/**
		* Writes content to a file
		*
		* @param file {String} the file to write to
		* @param content {String} the string to write
		* @param options {Object} options (optional) such as {binary : true}
		* @param callback {Function} callback when done
		* @param context {Object} optional context for the callback
		*/
		writeFile : function (file, content, options, callback, context) {
			if (!options) {
				options = {};
			} else if (typeof options === "function") {
				context = callback;
				callback = options;
				options = {};
			}
			deskWeb.FileSystem.writeFile(file, content, options).then(
				res => callback.call(context, null, res),
				err => callback.call(context, err));
		},

		/**
		* Writes an object to a JSON file
		*
		* @param file {String} the file to write to
		* @param content {Object} the object to write
		* @param callback {Function} callback when done
		* @param context {Object} optional context for the callback
		*/
		writeJSON : function (file, content, callback, context) {
			deskWeb.FileSystem.writeJSON(file, content).then(
				res => callback.call(context, null, res),
				err => callback.call(context, err));
		},

		/**
		* Writes content to a cached file
		*
		* @param name {String} the file name
		* @param content {Object} the content to write
		* @param callback {Function} callback when done, receives (err, file)
		* @param context {Object} optional context for the callback
		*/
		writeCachedFile : function (name, content, callback, context) {
			deskWeb.FileSystem.writeCachedFile(name, content).then(
				file => callback.call(context, null, file),
				err => callback.call(context, err));
		},

		/**
		* creates a (possibly already existing) directory
		* @param dir {String} the directory to create
		* @param callback {Function} success callback
		* @param context {Object} optional context for the callback
		*/
		mkdirp : function (dir, callback, context) {
			deskWeb.FileSystem.mkdirp(dir).then(
				res => callback.call(context, null, res),
				err => callback.call(context, err));
		},

		/**
		* extracts the directory from input file.
		*
		* @param file {String} the file
		* @return {string} the directory the file resides in
		*/
		getFileDirectory : function (file) {
			return deskWeb.FileSystem.getFileDirectory(file);
		},

        /**
		* returns the file extension
		*
		* @param file {String} the file
		* @return {string} file extension
		*/
        getFileExtension : function (file) {
			return deskWeb.FileSystem.getFileExtension(file);
		},

		/**
		* extracts the name from input file (without full path)
		*
		* @param file {String} the file
		* @return {string} name of the file
		*/
		getFileName  : function (file) {
			return deskWeb.FileSystem.getFileName(file);
		},

		/**
		* Translates a file path to an URL
		*
		* @param file {String} file path
		*
		* @return {String} the file URL
		*/
		getFileURL : function (file) {
			return deskWeb.FileSystem.getFileURL(file);
		},

		/**
		* traverse all files contained in the input directory
		*
		* @param directory {String} directory path
		* @param iterator {Function} iterator applied to each file name
		* @param asynchronous {Boolean} boolean to specify whether the iterator is an async one
		* @param callback {Function} callback when done
		* @param context {Object} optional context for the callback
		* @ignore (async.queue)
		*/
		traverse : function (directory, iterator, asynchronous, callback, context) {
			if (typeof asynchronous === "function") {
				context = callback;
				callback = asynchronous;
				asynchronous = false;
			}

			const join = require( "path" ).join;

			const crawler = async.queue( function ( directory, callback ) {

				desk.FileSystem.readDir(directory, function ( err, files ) {
					if ( err ) {
						console.warn( "error while traversing directory " + directory );
						console.warn( err );
						callback();
						return;
					}
					async.each( files, function ( file, cb ) {
						var fullFile = join( directory, file.name );
						if ( file.isDirectory ) {
							crawler.push( fullFile );
							cb();
							return;
						}
						if ( asynchronous ) {
							iterator( fullFile, cb );
						} else {
							iterator( fullFile );
							cb();
						}
					}, callback );
				} );

			}, 4);

			crawler.push(directory);
			crawler.drain( ( callback || function(){} ).bind( context ) );

		},

		/**
		* executes the javascript code in file
		* @param file {String} the file to execute
		* @param callback {Function} callback when done
		* @param context {Object} optional context for the callback
		*/
		executeScript : function (file, callback, context) {
			deskWeb.FileSystem.executeScript(file).then(
				() => callback && callback.call(context, null),
				err => callback && callback.call(context, err));
		},

		/**
		* tests whether a file (or directory) exists or not
		* @param path {String} the path to test
		* @param callback {Function} callback with error and boolean as parameter when done
		* @param context {Object} optional context for the callback
		*/
		exists : function (path, callback, context) {
			deskWeb.FileSystem.exists(path).then(
				res => callback.call(context, null, res),
				err => callback.call(context, err, false));
		},

		/**
		* gets the lists of files in a directory
		* @param path {String} the directory to list
		* @param callback {Function} callback with array of files as parameter
		* @param context {Object} optional context for the callback
		*/
		readDir : function (path, callback, context) {
			deskWeb.FileSystem.readDir(path).then(
				res => callback.call(context, null, res),
				err => callback.call(context, err, null));
		},

		/**
		* includes the scripts provided in the input array
		* @param scripts {Array} the scripts to load
		* @param callback {Function} callback when done
		* @param context {Object} optional context for the callback
		*/
		includeScripts : function( scripts, callback, context ) {
			deskWeb.FileSystem.includeScripts(scripts).then(
				() => callback && callback.call(context, null),
				err => callback && callback.call(context, err));
		},

		/**
		* Returns the base URL string
		*
		* @return {String} baseURL
		*/
		getBaseURL : function () {
			return deskWeb.FileSystem.getBaseURL();
		},

		/**
		* Sets the base URL string (delegated to desk-web)
		*
		* @param baseURL {String} baseURL
		*/
		setBaseURL : function ( baseURL ) {
			deskWeb.FileSystem.setBaseURL( baseURL );
		},

		/**
		* Download a file
		*
		* @param file {String} file path
		* @param downloadName {String} optional file download name
		*/
		downloadFile : function ( file, downloadName ) {
			deskWeb.FileSystem.downloadFile( file, downloadName );
		}

	},

	members : {

		/**
		* Returns the directory for the given file, session type and Id
		*
		* @param file {String} file path
		* @param sessionType {String} session type (e.g. "gcSegmentation")
		* @param sessionId {Number} session Id
		*
		* @return {String} directory path
		*/
		getSessionDirectory : function (file,sessionType,sessionId) {
			return file + "." + sessionType + "." + sessionId;
		},

		/**
		* creates an array containing sessions of given type (string)
		* sessions are directories for which the name contains in order:
		* -the file name
		* -the session type
		* -the session Id
		* all separated by a "."
		* @param file {String} file path
		* @param sessionType {String} session type (e.g. "gcSegmentation")
		* @param callback {Function} the callback when the list is constructed
		*
		* the array is the first parameter for the callback function
		*/ 
		getFileSessions : function (file, sessionType, callback) {
			if (sessionType === null) {
				alert('error : no session type asked');
				return;
			}

			var directory = desk.FileSystem.getFileDirectory(file);
			var shortFileName = desk.FileSystem.getFileName(file);
			desk.FileSystem.readDir(directory, function (err, files) {
				var sessions = [];
				files.forEach(function (child) {
					var childName = child.name;
					if (!child.isDirectory) {
						return;
					}
					//test if the directory begins like the file
					if (childName.substring(0, shortFileName.length + 1) !== (shortFileName + ".")) {
						return;
					}
					var remaining = childName.substring(shortFileName.length + 1);
					var session = remaining.substring(0, sessionType.length + 1);
					if (session == (sessionType + ".")) {
						sessions.push(parseInt(remaining.substring(session.length), 10));
					}
				});
				// we need to tweak the .sort() method so that it generates correct output for ints
				sessions.sort(function (a,b) {return b - a;});
				callback(sessions);
			});
		},

		/**
		* Creates a new session
		* sessions are directories for which the name contains in order:
		* -the file name
		* -the session type
		* -the session Id
		* all separated by a "."
		* @param file {String} file path
		* @param sessionType {String} session type (e.g. "gcSegmentation")
		* @param callback {Function} the callback when the session is created
		*
		* executes the callback with the new session Id as parameter when finished
		*/
		createNewSession : function (file, sessionType, callback) {
			this.getFileSessions(file, sessionType, function (sessions) {
				var newSessionId = sessions.length ? _.max(sessions) + 1 : 0;
				var lastSlash = file.lastIndexOf("/");
				var subdir = file.substring(lastSlash+1) + "." + sessionType + "." + newSessionId;

				desk.Actions.execute({
					action : "add_subdirectory",
					subdirectory_name : subdir,
					output_directory : file.substring(0,lastSlash)},
					function () {
						callback(newSessionId);
				});
			});
		}
	}
});
