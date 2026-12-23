#!/usr/bin/env node
'use strict';

const fs       = require('fs-extra'),
	  os       = require('os'),
	  path     = require('path'),
	  execSync = require('child_process').execSync;

require('shelljs/global');

const rootDir = path.join(os.homedir(), 'desk') + '/';
const addonsDir = path.join(rootDir, 'extensions/addons');
fs.mkdirsSync( addonsDir );
console.log( addonsDir );

// By default only the last version of each repo is checked out (shallow clone,
// no history, faster). Pass --full to clone the complete git history instead.
const shallow = process.argv.indexOf('--full') < 0;
const cloneDepth = shallow ? ' --depth 1' : '';

for ( let lib of ["ACVD", "OpenCTM"] ) {

	try {

		const directory = path.join(addonsDir, lib);

		rm('-rf', directory);

		const gitCLI = 'git clone' + cloneDepth + ' https://github.com/valette/' + lib;

		execSync(gitCLI, {cwd : addonsDir, stdio: 'inherit'});

		execSync('cmake . -DCMAKE_BUILD_TYPE=Release', 
			{cwd : directory, stdio: 'inherit'});

		execSync('make -j ' + os.cpus().length,
			{cwd : directory, stdio: 'inherit'});

	} catch (e) {

		console.log("Error : ");
		console.log(e);

	}

}

// draco mesh encoder (out-of-source build; draco's CMake rejects in-source builds)
try {

	const directory = path.join(addonsDir, 'draco');

	rm('-rf', directory);

	execSync('git clone' + cloneDepth + ' -b feat/vtk-mesh-reader https://github.com/valette/draco.git',
		{cwd : addonsDir, stdio: 'inherit'});

	const buildDir = path.join(directory, 'build');
	fs.mkdirsSync( buildDir );

	execSync('cmake .. -DCMAKE_BUILD_TYPE=Release',
		{cwd : buildDir, stdio: 'inherit'});

	execSync('make -j ' + os.cpus().length + ' draco_encoder',
		{cwd : buildDir, stdio: 'inherit'});

	const dracoJSON = {
		"actions" : {
			"draco_encoder" : {
				"parameters" : [
					{
						"name" : "inputMesh",
						"alias" : "input_mesh",
						"type" : "file",
						"required" : true,
						"prefix" : "-i "
					},
					{
						"name" : "positionQuantization",
						"type" : "int",
						"defaultValue" : 16,
						"prefix" : "-qp "
					},
					{
						"text" : " -o mesh.drc"
					}
				],
				"executable" : "build/draco_encoder"
			}
		}
	}

	fs.writeFileSync( path.join(directory, 'draco.json'), JSON.stringify( dracoJSON, null, 2 ) );

} catch (e) {

	console.log("Error : ");
	console.log(e);

}

// merge into includes.json if it already exists (keeps user entries and other fields)
let actions = {};

const includesJSONFile = path.join(addonsDir, 'includes.json');

try {

	if ( fs.existsSync( includesJSONFile ) ) {

		actions = JSON.parse( fs.readFileSync( includesJSONFile, 'utf8' ) );

	}

} catch (e) {

	actions = {};

}

// backwards compatibility : the file used to be written as a bare array
if ( Array.isArray( actions ) ) actions = { "include" : actions };

if ( !Array.isArray( actions.include ) ) actions.include = [];

for ( let include of [ "ACVD/ACVD.json", "OpenCTM/OpenCTM.json", "draco/draco.json" ] ) {

	if ( actions.include.indexOf( include ) < 0 ) actions.include.push( include );

}

fs.writeFileSync( includesJSONFile, JSON.stringify( actions, null, 2 ) );
