


// #region Imports

import { createRequire } from 'node:module';        // What: Create Require. Why: Playwright has to come from the audited project, so its browser build matches the project's own. How: This builds a require function rooted at the project.
import { execFileSync  } from 'node:child_process'; // What: Exec File Sync. Why: Only the files git tracks are read. How: This runs git ls-files in the project root and returns its output.
import { extname       } from 'node:path';          // What: Extension Name. Why: A file's kind decides how its comments are found. How: This returns a path's extension, dot included.
import { join          } from 'node:path';          // What: Join. Why: Tracked paths are relative to the project root. How: This joins the root and a path into one.
import { readFileSync  } from 'node:fs';            // What: Read File Sync. Why: Every file is read from its full text. How: This reads a file as UTF-8.
import { resolve       } from 'node:path';          // What: Resolve. Why: createRequire needs an absolute path, and the project may be given as a relative one. How: This turns the argument into an absolute path.
import { statSync      } from 'node:fs';            // What: Stat Sync. Why: A tracked entry can be a symlink to a folder, which has no text to read. How: This reads whether a path is a regular file.


import type * as PlaModTyp from 'playwright'; // What: Playwright Module Type. Why: The browser and page types describe what the evaluator holds, while the module itself loads from the audited project at run time. How: This names the types from a type-only import.

// #endregion Imports



/**
 * tokens.ts = Token Value Comment Checker
 *
 * @summary
 * Checks every comment that quotes a design token's value in a project
 * against what the token really resolves to, under "Token value comments"
 * and "Token value comments in JavaScript" in the user-level CLAUDE.md. It
 * reads the custom properties the project's global stylesheet defines in
 * :root, rewrites each one into a unitless twin (every rem, em, px, ms, and
 * vw length becomes its number in pixels or milliseconds), and has Chromium
 * evaluate the twins, so calc, pow, and sqrt resolve exactly. Then it reads
 * every tracked stylesheet, script, and page for a var() read, a rhythm,
 * duration, or easing call, or an icon size step, works out the entries the
 * line's comment should hold (the token's expanded name, its sign, and its
 * value as it renders), and compares them with the comment it has. It also
 * checks each :root definition's own What label the same way.
 *
 * Run it as node ~/projects/claude-rules/audit/tokens.ts <project-root>. It
 * prints one finding per line as file:line - kind - found - expected, the
 * kinds being missing, name, order, loose-about, sign, value, and separator,
 * then a count by kind, the lines it could not decide (a clamp, a viewport
 * or percentage unit, mixed units, a color derived from another), and the
 * total. It exits with 1 when anything was found, or 2 when no project was
 * given. Playwright loads from the project's own node_modules, and Node
 * strips this file's own types, so Node 23.6 or newer runs it directly.
 *
 * Sections:
 *  - Types
 *  - Constants
 *  - Module State
 *  - Helpers
 *  - Module Init
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
*/



// #region Types

type CalNodTyp = { kidArr : CalNodTyp[], opeStr : string, parObj : CalNodTyp | null, tokStr : string, valStr : string }; // What: Calc Node Type. Why: The multi-token reader needs each var leaf's place in its calc to decide whether a unit multiplies it. How: This holds a node's operator or leaf kind, its children, its parent, its token name, and its literal text.

type ExpEntTyp = { indNum : number, namStr : string, sigStr : string, tokStr : string, valStr : string | null }; // What: Expected Entry Type. Why: A comment's token entries are built, ordered, and compared as one shape. How: This holds the entry's position in the line, its expanded name, its sign, its token, and its value, which is null when only the name can be checked.

type IssRecTyp = { expStr : string, fouStr : string, kinStr : string }; // What: Issue Record Type. Why: Each mismatch is printed with what the line has and what it should have. How: This holds the expected text, the found text, and the kind of mismatch.

type LinRecTyp = { codStr : string, comArr : string[], linNum : number }; // What: Line Record Type. Why: Each line's code and comments are read apart. How: This holds the code with comments removed, the comment texts, and the one-based line number.

type TokDefTyp = { expStr : string, kinStr : string, labStr : string, linNum : number, namStr : string, tokStr : string }; // What: Token Definition Type. Why: Every :root definition is read, resolved, and checked as one shape. How: This holds the authored expression, its kind, its What label, its line, its expanded name, and its property name.

// #endregion Types



// #region Constants

const EXA_TOL_NUM = 1e-9;                                                                                                                                                                                                                                                                                                                                                                             // What: Exact Tolerance Number. Why: A value counts as exact when rounding it changes nothing, but floating point leaves tiny noise. How: This is the relative difference below which a value is exact.
const EXT_LIS_SET = new Set( [ '.css', '.html', '.ts', '.tsx' ] );                                                                                                                                                                                                                                                                                                                                  // What: Extension List Set. Why: Only these files read tokens. How: This lists the stylesheet, page, and script extensions.
const FAM_NAM_OBJ : Record< string, string > = { 'bor-wid' : 'Border Width', 'cdn-pow' : 'Core-Design-Number to the Power of', 'dur-ani' : 'Duration Animation', 'dur-tra' : 'Duration Transition', 'fon-siz' : 'Font Size', 'hor-rhy' : 'Horizontal Rhythm', 'rad-bor' : 'Radius Border', 'spa-hor' : 'Spacing Horizontal', 'spa-ver' : 'Spacing Vertical', 'ver-rhy' : 'Vertical Rhythm' }; // What: Family Name Object. Why: A token's expanded name starts with its family's words. How: This maps each scale family's two leading segments to those words.
const SEN_VAL_NUM = -987654321.5;                                                                                                                                                                                                                                                                                                                                                                     // What: Sentinel Value Number. Why: A property that fails to resolve falls back to its initial value, which has to be told apart from any real result. How: This is a number no token resolves to.
const SIZ_NAM_OBJ : Record< string, string > = { bas : 'Base', lar : 'Large', med : 'Medium', sma : 'Small', xla : 'Extra Large', xsm : 'Extra Small' };                                                                                                                                                                                                                                              // What: Size Name Object. Why: A scale step named by size expands to a word. How: This maps each size segment to its word.
const UNI_MAP_OBJ : Record< string, string > = { em : 'em', ms : 'ms', px : 'px', rem : 'px', vw : 'px' };                                                                                                                                                                                                                                                                                         // What: Unit Map Object. Why: A rem or viewport length renders in pixels, while em and ms keep their unit. How: This maps each unit a token uses to the unit its value is written in.
const VIE_WID_NUM = 1920;                                                                                                                                                                                                                                                                                                                                                                             // What: Viewport Width Number. Why: A viewport length needs one width to resolve at, which the comments quote. How: This is the width in pixels, matching the "@ 1,920px width" notes.

// #endregion Constants



// #region Module State

const rooDirStr = process.argv[ 2 ] ? resolve( process.argv[ 2 ] ) : ''; // What: Root Directory String. Why: Every read covers the project given on the command line. How: This resolves the first argument to an absolute path, or holds an empty string when none was given.


if ( !rooDirStr ) { // What: Usage Guard. Why: The checker has nothing to read without a project. How: This prints the usage line and exits with 2.


	console.error( 'usage: node tokens.ts <project-root>' ); // What: Usage Message Call. Why: The person running it should learn what it expects. How: This prints the usage line to standard error.

	process.exit( 2 ); // What: Usage Exit Call. Why: A missing argument is an error, distinct from a run that found something. How: This exits with 2.


}



const reqModFun = createRequire( join( rooDirStr, 'package.json' ) ); // What: Require Module Function. Why: Playwright has to load from the audited project. How: This builds a require function that resolves packages from the project root.
const gitOutStr = execFileSync( 'git', [ 'ls-files' ], { cwd : rooDirStr, encoding : 'utf8' } ); // What: Git Output String. Why: Only tracked files are read, so ignored output never counts. How: This runs git ls-files in the project root.

const plaModObj : typeof PlaModTyp = reqModFun( 'playwright' ); // What: Playwright Module Object. Why: Chromium evaluates the token expressions. How: This loads the project's playwright package.

const filLisArr = gitOutStr.split( '\n' ).filter( ( filPatStr ) => EXT_LIS_SET.has( extname( filPatStr ) ) && statSync( join( rooDirStr, filPatStr ) ).isFile() ); // What: File List Array. Why: Each file is read the same way. How: This keeps every tracked path with a stylesheet, page, or script extension that is a regular file.

const styPatStr = filLisArr.find( ( filPatStr ) => filPatStr.endsWith( 'styles.css' ) && /^:root\b/m.test( readFileSync( join( rooDirStr, filPatStr ), 'utf8' ) ) ) ?? ''; // What: Stylesheet Path String. Why: The tokens are the custom properties the global stylesheet defines in :root. How: This takes the first tracked styles.css that has a :root rule, or an empty string.


if ( !styPatStr ) { // What: Stylesheet Guard. Why: Without a global stylesheet there are no tokens to resolve. How: This prints what is missing and exits with 2.


	console.error( 'no tracked styles.css with a :root rule' ); // What: Stylesheet Message Call. Why: The person running it should learn what it looked for. How: This prints the problem to standard error.

	process.exit( 2 ); // What: Stylesheet Exit Call. Why: A project with no tokens is a usage error, distinct from a run that found something. How: This exits with 2.


}



const styTexStr = readFileSync( join( rooDirStr, styPatStr ), 'utf8' ); // What: Stylesheet Text String. Why: The definitions and the root font size are read from it. How: This reads the stylesheet as UTF-8.

const rooPixNum = Number( styTexStr.match( /(?:^|\n)html\s*\{[^}]*?font-size\s*:\s*([\d.]+)%/ )?.[ 1 ] ?? 100 ) * 16 / 100; // What: Root Pixel Number. Why: A rem length is the root font size times its number, and the stylesheet sets that as a percentage of the browser's 16px. How: This reads the html rule's font-size percentage and applies it to 16, or uses 16 when there is none.


const evaCacMap = new Map< string, number | null >(); // What: Evaluate Cache Map. Why: Many lines read the same expression, and each evaluation is a round trip to the browser. How: This maps an expression to the number it resolved to, or null when it didn't resolve.
const uniCacMap = new Map< string, string >();         // What: Unit Cache Map. Why: A token's unit is worked out through the tokens its definition reads. How: This maps a token name to its unit, or to und or mix when it has none that can be quoted.
const undLocMap = new Map< string, string[] >();       // What: Undecided Location Map. Why: The run reports the lines it could not decide, by reason. How: This maps a reason to the file and line of each line that had it.


let broLauObj : PlaModTyp.Browser | undefined; // What: Browser Launched Object. Why: Chromium has to close once the run ends. How: This holds the launched browser, assigned in Module Init.
let evaPagObj : PlaModTyp.Page | undefined;    // What: Evaluator Page Object. Why: Every expression is evaluated on one page that holds the twin definitions. How: This holds that page, assigned in Module Init.

// #endregion Module State



// #region Helpers

// #region sepNumFun

/**
 * sepNumFun = Separator Number Function
 *
 * @summary
 * Writes a number's whole part with thousands separators, as the comments
 * rule asks for any quantity of 1,000 or more, and leaves its decimals
 * untouched.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param numStr - Number String: The number already written as text.
 *
 * @returns The same number with a comma between each group of three digits
 *          in its whole part.
 *
 * @example
 * ```ts
 * sepNumFun('1130.019')
 * // => '1,130.019'
 * ```
 *
*/

const sepNumFun = ( numStr : string ) : string => numStr.replace( /^(\d+)/, ( ...argArr : string[] ) => argArr[ 1 ].replace( /\B(?=(\d{3})+(?!\d))/g, ',' ) ); // What: Separator Number Function. Why: Quantities of 1,000 and up are written with separators in comments. How: This groups the digits before the decimal point in threes.

// #endregion sepNumFun



// #region fmtNumFun

/**
 * fmtNumFun = Format Number Function
 *
 * @summary
 * Writes a resolved value the way a token value comment does: to 3 decimals,
 * or 1 for milliseconds, with thousands separators, its unit after it, and a
 * leading minus for a negative. A value that rounding doesn't change is
 * exact, written plainly after "=", while any other is written in full after
 * "~=".
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param valNum - Value Number: The resolved value, in pixels, ems, or
 *                 milliseconds, or with no unit.
 * @param uniStr - Unit String: The unit to write after it, empty for none.
 *
 * @returns The sign to put before the value and the value's text.
 *
 * @example
 * ```ts
 * fmtNumFun(1130.0186, 'ms')
 * // => { sigStr : '~=', valStr : '1,130.0ms' }
 * ```
 *
*/

const fmtNumFun = ( valNum : number, uniStr : string ) : { sigStr : string, valStr : string } => { // What: Format Number Function. Why: Every numeric entry is written in one form. How: This rounds the value, decides whether it was exact, and joins the sign, separators, and unit.


	const absNum = Math.abs( valNum ); // What: Absolute Number. Why: The sign is written apart from the digits. How: This drops the value's sign.

	const fixStr = absNum.toFixed( uniStr === 'ms' ? 1 : 3 ); // What: Fixed String. Why: Comments quote 3 decimals, or 1 for milliseconds. How: This rounds the magnitude to that many places.

	const exaBoo = Math.abs( absNum - Number( fixStr ) ) <= EXA_TOL_NUM * Math.max( 1, absNum ); // What: Exact Boolean. Why: An exact value takes "=" and a rounded one takes "~=". How: This is true when rounding moved the value by no more than the tolerance.

	const digStr = exaBoo ? String( Number( fixStr ) ) : fixStr; // What: Digit String. Why: An exact value drops its trailing zeros, while a rounded one keeps all its decimals. How: This keeps the rounded text for a rounded value and its plain number for an exact one.

	const minStr = valNum < 0 && Number( fixStr ) !== 0 ? '-' : ''; // What: Minus String. Why: A negative value shows its sign unless it rounds to zero. How: This is a hyphen for a value below zero that doesn't round to zero.



	return { sigStr : exaBoo ? '=' : '~=', valStr : `${ minStr }${ sepNumFun( digStr ) }${ uniStr }` }; // What: Format Return. Why: The caller needs the sign and the value text apart. How: This returns the sign and the signed, separated, united text.


};

// #endregion fmtNumFun



// #region scaFilFun

/**
 * scaFilFun = Scan File Function
 *
 * @summary
 * Splits a file into lines and separates each line's code from its
 * comments. A stylesheet or page reads block comments, and a script also
 * reads line comments, which it splits where a second line comment starts.
 * Text inside a quoted string is code, so a URL's slashes never open a
 * comment, and a block comment left open at a line's end carries onto the
 * next line, where it counts as comment.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param texStr - Text String: The file's full text.
 * @param extStr - Extension String: The file's extension, dot included.
 *
 * @returns One record per line with its code, its comment texts, and its
 *          line number.
 *
 * @example
 * ```ts
 * scaFilFun('a : 1; /* What: Note. *\/', '.css')
 * // => [ { codStr : 'a : 1; ', comArr : [ 'What: Note.' ], linNum : 1 } ]
 * ```
 *
*/

const scaFilFun = ( texStr : string, extStr : string ) : LinRecTyp[] => { // What: Scan File Function. Why: Every read is judged by the code and comments on its own line. How: This walks each line's characters with a quote state and a comment state.


	const scrBoo = extStr === '.ts' || extStr === '.tsx'; // What: Script Boolean. Why: Only scripts have line comments. How: This is true for a script extension.

	const recArr : LinRecTyp[] = []; // What: Record Array. Why: The lines are returned together. How: This collects one record per line.

	let cloStr = ''; // What: Close String. Why: A block comment can run past its line, and its closing marker depends on the file's kind. How: This holds the marker the open block waits for, or an empty string when none is open.

	let quoStr = ''; // What: Quote String. Why: A quote opens a string that hides comment markers until it closes. How: This holds the open quote character, or an empty string.



	for ( const [ linIndNum, linStr ] of texStr.split( '\n' ).entries() ) { // What: Line Loop. Why: Each line is split into code and comments. How: This walks the lines with their zero-based index.


		let codStr = ''; // What: Code String. Why: The line's code is gathered without its comments. How: This collects the characters outside comments.

		const comArr : string[] = []; // What: Comment Array. Why: A line can hold several comments. How: This collects each comment's text.

		let chaIndNum = 0; // What: Character Index Number. Why: The scan moves along the line one step at a time. How: This holds the next character to read.



		while ( chaIndNum < linStr.length ) { // What: Character Loop. Why: Each position is either code, a quote, or a comment marker. How: This runs until the line's end.


			if ( cloStr ) { // What: Open Block Branch. Why: Inside a block comment everything is comment until its closing marker. How: This reads up to the marker or the line's end.


				const endIndNum = linStr.indexOf( cloStr, chaIndNum ); // What: End Index Number. Why: The block may close on this line. How: This finds the closing marker from the current position.

				comArr.push( linStr.slice( chaIndNum, endIndNum < 0 ? linStr.length : endIndNum ).trim() ); // What: Block Text Push. Why: The comment's words are kept for the token comparison. How: This adds the text up to the marker or the line's end.

				chaIndNum = endIndNum < 0 ? linStr.length : endIndNum + cloStr.length; // What: Block Advance. Why: The scan resumes after the marker, or ends with the line. How: This moves past the marker or to the line's end.

				if ( endIndNum >= 0 ) cloStr = ''; // What: Block Close. Why: The comment ended on this line. How: This clears the awaited marker.

				continue; // What: Block Continue. Why: The rest of the loop reads code. How: This starts the next position.


			}



			const chaStr = linStr[ chaIndNum ]; // What: Character String. Why: Quotes and markers start with one character. How: This reads the character at the position.

			const twoStr = linStr.slice( chaIndNum, chaIndNum + 2 ); // What: Two String. Why: Comment markers are two characters long. How: This reads the next two characters.


			if ( quoStr ) { // What: Open String Branch. Why: A quoted string is code, whatever it holds. How: This keeps the character and closes the string at its quote.


				codStr += chaStr; // What: String Code Append. Why: The string's text is part of the line's code. How: This adds the character.

				if ( chaStr === '\\' && scrBoo ) { codStr += linStr[ chaIndNum + 1 ] ?? ''; chaIndNum += 2; continue; } // What: Escape Skip. Why: An escaped quote doesn't end a script string. How: This keeps the next character and moves past both.

				if ( chaStr === quoStr ) quoStr = ''; // What: String Close. Why: The matching quote ends the string. How: This clears the open quote.

				chaIndNum++; // What: String Advance. Why: The scan moves on. How: This steps one character.

				continue; // What: String Continue. Why: The rest of the loop reads code outside strings. How: This starts the next position.


			}



			if ( chaStr === "'" || chaStr === '"' || ( chaStr === '`' && scrBoo ) ) quoStr = chaStr; // What: String Open. Why: A quote starts a string. How: This remembers the quote character, and the code branch below keeps it.


			if ( !quoStr && twoStr === '/*' ) { cloStr = '*/'; chaIndNum += 2; continue; } // What: Block Open. Why: A slash and star start a block comment. How: This awaits the closing marker and moves past the opener.

			if ( !quoStr && extStr === '.html' && linStr.startsWith( '<!--', chaIndNum ) ) { cloStr = '-->'; chaIndNum += 4; continue; } // What: HTML Comment Open. Why: A page also has HTML comments. How: This awaits the closing marker and moves past the opener.

			if ( !quoStr && scrBoo && twoStr === '//' ) { comArr.push( ...linStr.slice( chaIndNum + 2 ).split( /\s\/\/\s/ ).map( ( texPieStr ) => texPieStr.trim() ) ); break; } // What: Line Comment. Why: A script's line comment runs to the line's end, and may chain several. How: This splits the rest where another line comment starts and ends the line.



			codStr += chaStr; // What: Code Append. Why: Everything else is code. How: This adds the character.

			chaIndNum++; // What: Code Advance. Why: The scan moves on. How: This steps one character.


		}



		if ( quoStr && quoStr !== '`' ) quoStr = ''; // What: Quote Reset. Why: Only a template string runs past its line. How: This clears an open quote that isn't a backtick.

		recArr.push( { codStr, comArr, linNum : linIndNum + 1 } ); // What: Record Push. Why: The line joins the result. How: This adds its code, comments, and number.


	}



	return recArr; // What: Scan Return. Why: The caller reads every line's record. How: This returns the records.


};

// #endregion scaFilFun



// #region famNamFun

/**
 * famNamFun = Family Name Function
 *
 * @summary
 * Expands a scale token's property name into the words its What label
 * should open with, following "Custom property naming" in CLAUDE.md: the
 * family's words, then "Base", "Base Plus N", or "Base Minus N" for a
 * rhythm step, a size word, a power with its Negative or Reciprocal, or a
 * horizontal rhythm number, Minimum, or Maximum. A token outside the scale
 * families has no expansion this can decide.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param tokStr - Token String: The custom property's name, dashes
 *                 included.
 *
 * @returns The expanded name, or an empty string when the token isn't in a
 *          scale family.
 *
 * @example
 * ```ts
 * famNamFun('--ver-rhy-p03')
 * // => 'Vertical Rhythm Base Plus 3'
 * ```
 *
*/

const famNamFun = ( tokStr : string ) : string => { // What: Family Name Function. Why: A definition's label name is checked against the token name. How: This splits the name into its family and tail and expands the tail by its shape.


	const segArr = tokStr.slice( 2 ).split( '-' ); // What: Segment Array. Why: The first two segments name the family and the rest is the tail. How: This splits the name without its dashes prefix.

	const famStr = FAM_NAM_OBJ[ segArr.slice( 0, 2 ).join( '-' ) ]; // What: Family String. Why: The family's words open every name in it. How: This looks up the first two segments.

	const tai1Str = segArr[ 2 ] ?? ''; // What: Tail First String. Why: The tail's shape decides its words. How: This reads the third segment.



	if ( !famStr ) return ''; // What: Unknown Family Guard. Why: A token outside the scale families can't be expanded here. How: This returns an empty string when the family isn't listed.

	if ( segArr[ 0 ] === 'cdn' ) return `${ famStr } ${ Number( tai1Str ) }${ segArr[ 3 ] === 'neg' ? ' Negative' : '' }${ segArr[ 3 ] === 'rec' ? ' Reciprocal' : '' }`; // What: Power Branch. Why: A power token reads its exponent, then Negative or Reciprocal. How: This writes the number and the suffix word.

	if ( segArr[ 0 ] === 'hor' ) return `${ famStr } ${ tai1Str === 'min' ? 'Minimum' : tai1Str === 'max' ? 'Maximum' : Number( tai1Str ) }`; // What: Horizontal Branch. Why: A horizontal rhythm token is a step number, Minimum, or Maximum. How: This writes the word or the step number.

	if ( /^[pm]\d+$/.test( tai1Str ) ) return `${ famStr } Base ${ tai1Str[ 0 ] === 'p' ? 'Plus' : 'Minus' } ${ Number( tai1Str.slice( 1 ) ) }`; // What: Step Branch. Why: A step is named by its distance from the base. How: This writes Plus or Minus and the step's number.

	if ( SIZ_NAM_OBJ[ tai1Str ] ) return `${ famStr } ${ SIZ_NAM_OBJ[ tai1Str ] }`; // What: Size Branch. Why: A size step names its size word. How: This looks the word up.



	return ''; // What: No Expansion Return. Why: The tail is a shape this can't decide. How: This returns an empty string.


};

// #endregion famNamFun



// #region defLisFun

/**
 * defLisFun = Definition List Function
 *
 * @summary
 * Reads every custom property the global stylesheet defines inside its
 * :root rule, one definition per line, from the stylesheet's scanned
 * lines. It takes each definition's authored expression, its What label (the
 * text after "What:" up to the first ". Why:"), and the name that label
 * opens with, and gives it a kind by its name: a color, an easing curve, a
 * font family, a shadow, an empty placeholder, or a number.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param recArr - Record Array: The stylesheet's scanned lines.
 *
 * @returns The definitions in file order, with the first and last line
 *          numbers of the :root rule.
 *
 * @example
 * ```ts
 * defLisFun(scaFilFun(styTexStr, '.css'))
 * // => { defArr : [ { tokStr : '--bor-wid-sma', ... } ], endNum : 420, ... }
 * ```
 *
*/

const defLisFun = ( recArr : LinRecTyp[] ) : { defArr : TokDefTyp[], endNum : number, staNum : number } => { // What: Definition List Function. Why: The definitions are the tokens every read is compared with. How: This finds the :root rule's lines and parses each custom property declaration in them.


	const linArr = styTexStr.split( '\n' ); // What: Line Array. Why: The rule's first and last lines are found on the raw text. How: This splits the stylesheet's text into lines.

	const staNum = linArr.findIndex( ( linStr ) => /^:root\b/.test( linStr ) ) + 1; // What: Start Number. Why: The definitions begin at the :root rule. How: This finds the one-based line of the rule, or zero when there is none.

	const endNum = linArr.findIndex( ( linStr, linIndNum ) => linIndNum + 1 > staNum && linStr === '}' ) + 1; // What: End Number. Why: The rule closes at the first brace in column zero after it opens. How: This finds that one-based line.

	const defArr : TokDefTyp[] = []; // What: Definition Array. Why: The definitions are returned together. How: This collects one entry per custom property.



	for ( const recObj of recArr.filter( ( linRecObj ) => linRecObj.linNum > staNum && linRecObj.linNum < endNum ) ) { // What: Rule Line Loop. Why: Every line inside the rule may define a token. How: This walks the scanned lines between the rule's first and last.


		const matArr = recObj.codStr.match( /^\s*(--[\w-]+)\s*:\s*(.*?)\s*;\s*$/ ); // What: Match Array. Why: A definition is a custom property, a colon, a value, and a semicolon. How: This matches that shape on the line's code.

		const labStr = ( recObj.comArr.find( ( comStr ) => comStr.startsWith( 'What:' ) ) ?? '' ).slice( 5 ).split( /\.\s+Why:/ )[ 0 ].trim(); // What: Label String. Why: The What label states the token's name and value. How: This takes the first What comment's text up to its Why.


		if ( !matArr ) continue; // What: Definition Guard. Why: Only a custom property declaration defines a token. How: This skips every other line.



		const tokStr = matArr[ 1 ]; // What: Token String. Why: The property name keys the definition. How: This reads the first capture.

		const kinStr = matArr[ 2 ] === '' ? 'empty' : tokStr.endsWith( '-col' ) || /^(oklch|rgb|hsl|color-mix|#)/.test( matArr[ 2 ] ) ? 'color' : tokStr.endsWith( '-eas' ) ? 'easing' : tokStr.endsWith( '-sha' ) ? 'shadow' : tokStr.startsWith( '--fon-fam-' ) ? 'font' : 'number'; // What: Kind String. Why: Each kind is quoted a different way. How: This reads the kind from the value being empty or a color function, or from the name's ending.


		defArr.push( { expStr : matArr[ 2 ], kinStr, labStr, linNum : recObj.linNum, namStr : labStr.split( /\s(?:~=|=)\s|,\s+about\s/ )[ 0 ], tokStr } ); // What: Definition Push. Why: The token joins the result. How: This adds its expression, kind, label, line, name, and property name.


	}



	return { defArr, endNum, staNum }; // What: Definition Return. Why: The caller needs the tokens and the rule's lines. How: This returns the definitions and the rule's bounds.


};

// #endregion defLisFun


const styRecArr = scaFilFun( styTexStr, '.css' );                  // What: Stylesheet Record Array. Why: The definitions are read from the stylesheet's scanned lines. How: This scans the stylesheet as a CSS file.
const defResObj = defLisFun( styRecArr );                           // What: Definition Result Object. Why: The tokens and the rule's lines are read together. How: This parses the :root rule.
const defMapObj = new Map( defResObj.defArr.map( ( defObj ) => [ defObj.tokStr, defObj ] ) ); // What: Definition Map Object. Why: A read finds its token's definition by name. How: This maps each custom property name to its definition.

const namLisSet = new Set( [ ...defResObj.defArr.map( ( defObj ) => defObj.namStr ), ...defResObj.defArr.filter( ( defObj ) => /^--dur-(ani|tra)-/.test( defObj.tokStr ) ).map( ( defObj ) => defObj.namStr.replace( /^Duration (Animation|Transition)/, 'Duration' ) ) ].filter( Boolean ) ); // What: Name List Set. Why: A comment's entries are split apart at the known names, and a duration read through its helper is named without its scale. How: This lists every label name, plus each duration step's name with its scale word dropped.

const namSorArr = [ ...namLisSet ].sort( ( namOneStr, namTwoStr ) => namTwoStr.length - namOneStr.length ); // What: Name Sorted Array. Why: The longest known name has to match first, since one name can start another. How: This lists the known names longest first.

const namSplReg = new RegExp( `, (?=(?:${ namSorArr.map( ( namStr ) => namStr.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' ) ).join( '|' ) })(?:\\s|,|$))` ); // What: Name Split RegExp. Why: A comment's entries are told apart by where a known name starts after a comma, since a font list has commas of its own. How: This matches a comma and space followed by any known name, longest first.



// #region twiExpFun

/**
 * twiExpFun = Twin Expression Function
 *
 * @summary
 * Rewrites a CSS expression into its unitless twin: every rem, em, px, ms,
 * and vw length becomes its number (a rem as pixels at the root font size,
 * a vw at the viewport width), so a calc, pow, or sqrt over them evaluates
 * to a plain number in one unit, the way the unit helpers name it. The
 * expression's var() references stay as they are, since the page holds a
 * twin of each definition too.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param expStr - Expression String: The authored CSS expression.
 *
 * @returns The expression with its lengths turned into numbers.
 *
 * @example
 * ```ts
 * twiExpFun('calc( var( --ver-rhy-bas ) * 1rem )')
 * // => 'calc( var( --ver-rhy-bas ) * 11 )'
 * ```
 *
*/

const twiExpFun = ( expStr : string ) : string => expStr.replace( /(-?\d*\.?\d+)(rem|em|px|ms|vw)(?![\w-])/g, ( ...argArr : string[] ) => String( Number( argArr[ 1 ] ) * ( argArr[ 2 ] === 'rem' ? rooPixNum : argArr[ 2 ] === 'vw' ? VIE_WID_NUM / 100 : 1 ) ) ); // What: Twin Expression Function. Why: The browser evaluates one unit at a time. How: This replaces each length with its number, scaled by the root size or the viewport.

// #endregion twiExpFun



// #region uniExpFun

/**
 * uniExpFun = Unit Expression Function
 *
 * @summary
 * Works out the unit an expression's value is written in: the units of its
 * literal lengths (rem, px, and vw read as pixels, em as ems, ms as
 * milliseconds) together with the units of the tokens it reads, followed
 * through their own definitions. No unit gives an empty string. A unit the
 * comments don't quote (a percentage, a viewport height, an angle), a
 * token that isn't a number, or two different units give und or mix, which
 * the caller treats as undecidable.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param expStr - Expression String: The CSS expression to read.
 * @param seeSet - Seen Set: The tokens already being followed, so a
 *                 definition that reads itself can't loop.
 *
 * @returns The unit's text, an empty string for none, or und or mix.
 *
 * @example
 * ```ts
 * uniExpFun('calc( var( --ver-rhy-bas ) * 1rem )', new Set())
 * // => 'px'
 * ```
 *
*/

const uniExpFun = ( expStr : string, seeSet : Set< string > = new Set() ) : string => { // What: Unit Expression Function. Why: A value is written with the unit it renders in. How: This collects the units of the literals and of the tokens read, then names the one unit or the problem.


	const uniSet = new Set< string >(); // What: Unit Set. Why: More than one unit means the expression can't be quoted as one value. How: This collects each unit found.


	for ( const matArr of expStr.matchAll( /(\d)([a-z%]+)(?![\w-])/gi ) ) { // What: Literal Unit Loop. Why: Each length literal has a unit. How: This walks each digit followed by letters or a percent sign.


		uniSet.add( UNI_MAP_OBJ[ matArr[ 2 ] ] ?? 'und' ); // What: Literal Unit Add. Why: A unit outside the quoted ones makes the value undecidable. How: This adds the mapped unit, or und for an unlisted one.


	}



	for ( const matArr of expStr.matchAll( /var\(\s*(--[\w-]+)/g ) ) { // What: Token Unit Loop. Why: A token read carries its own definition's unit. How: This walks each var() reference.


		const defObj = defMapObj.get( matArr[ 1 ] ); // What: Definition Object. Why: Only the project's own tokens have a definition to follow. How: This looks the token up.


		if ( !defObj || seeSet.has( matArr[ 1 ] ) ) continue; // What: Followed Guard. Why: An unknown token or one already being followed adds nothing. How: This skips it.



		if ( defObj.kinStr !== 'number' ) uniSet.add( 'und' ); // What: Non-Number Token Add. Why: A color, easing, or font isn't part of a number's unit. How: This marks the expression undecidable.

		else uniSet.add( uniCacMap.get( matArr[ 1 ] ) ?? uniTokFun( matArr[ 1 ], seeSet ) ); // What: Number Token Add. Why: A number token's unit is the unit of what it reads. How: This adds the cached unit, or works it out.


	}



	uniSet.delete( '' ); // What: Empty Unit Drop. Why: A unitless token adds no unit. How: This removes the empty entry.


	return uniSet.has( 'und' ) ? 'und' : uniSet.size > 1 ? 'mix' : [ ...uniSet ][ 0 ] ?? ''; // What: Unit Return. Why: The caller needs one unit or the reason there isn't one. How: This returns und, mix, the single unit, or an empty string.


};

// #endregion uniExpFun


const uniTokFun = ( tokStr : string, seeSet : Set< string > ) : string => { // What: Unit Token Function. Why: A token's unit comes from its own definition. How: This reads the definition's unit with the token marked as followed, and caches it.

	const uniStr = uniExpFun( defMapObj.get( tokStr )!.expStr, new Set( [ ...seeSet, tokStr ] ) ); // What: Token Unit String. Why: The definition's expression holds the unit. How: This reads it, following the tokens it reads. // What: Non-Null Note. Why: The caller only asks for a token with a definition. How: The map holds every :root definition.

	uniCacMap.set( tokStr, uniStr ); // What: Unit Cache Set. Why: Later reads of this token skip the walk. How: This stores the unit.

	return uniStr; // What: Token Unit Return. Why: The caller needs the unit. How: This returns it.

};



// #region evaNumFun

/**
 * evaNumFun = Evaluate Number Function
 *
 * @summary
 * Has the page evaluate one unitless twin expression as a number. A custom
 * property registered with a number syntax is set to the expression, and
 * its computed value is read back as a typed number at full precision, so
 * calc, pow, and sqrt resolve in the browser rather than in this script.
 * An expression that doesn't resolve (a missing token, a unit left in it)
 * gives null. Results are cached by expression.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param expStr - Expression String: The twin expression to evaluate.
 *
 * @returns A promise that resolves with the number, or null when the
 *          expression doesn't resolve.
 *
 * @example
 * ```ts
 * await evaNumFun('calc( var( --ver-rhy-bas ) * 11 )')
 * // => 14.572...
 * ```
 *
*/

const evaNumFun = async ( expStr : string ) : Promise< number | null > => { // What: Evaluate Number Function. Why: Token values come from the browser's own math. How: This sets the probe property on the page and reads its typed value, or returns the cached result.


	if ( evaCacMap.has( expStr ) ) return evaCacMap.get( expStr ) ?? null; // What: Cache Guard. Why: A repeated expression needs no second round trip. How: This returns the stored result.



	const resNum = await evaPagObj!.evaluate( ( expTexStr : string ) => { // What: Page Evaluation. Why: The browser holds the twin definitions the expression reads. How: This sets the probe property to the expression and reads its computed value. // What: Non-Null Note. Why: Module Init opens the page before any evaluation. How: The page is assigned right after the browser launches.


		const proEle = document.getElementById( 'pro' )!; // What: Probe Element. Why: A registered property computes on an element. How: This reads the probe the page was built with. // What: Non-Null Note. Why: The page's content holds the probe. How: The setup writes an element with that id.

		proEle.style.removeProperty( '--pr' ); // What: Probe Reset. Why: An expression that fails to parse leaves the last value in place. How: This clears the property first.

		proEle.style.setProperty( '--pr', expTexStr ); // What: Probe Set. Why: The browser computes the expression when it's set. How: This writes the expression to the registered property.

		const valObj = proEle.computedStyleMap().get( '--pr' ) as { value? : number } | undefined; // What: Value Object. Why: The typed value carries the number at full precision. How: This reads the computed typed value. // What: Type Assertion Note. Why: The typed object model's union type has no value field on every member. How: A registered number property always gives a unit value.



		return valObj?.value ?? null; // What: Value Return. Why: The caller needs the number. How: This returns it, or null.


	}, expStr ); // What: Evaluation Argument. Why: The callback runs in the page and can't see this script's variables. How: This passes the expression in.



	const finNum = resNum === SEN_VAL_NUM || resNum === null ? null : resNum; // What: Final Number. Why: The initial value means the expression didn't resolve. How: This turns the sentinel into null.

	evaCacMap.set( expStr, finNum ); // What: Cache Set. Why: Later reads of this expression skip the browser. How: This stores the result.



	return finNum; // What: Evaluate Return. Why: The caller needs the number. How: This returns it.


};

// #endregion evaNumFun



// #region splTopFun

/**
 * splTopFun = Split Top Function
 *
 * @summary
 * Splits text at a separator character that sits outside every pair of
 * parentheses, so a comma inside oklch( ) or a space inside calc( ) never
 * splits. Each piece is trimmed and an empty one is dropped.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param texStr - Text String: The text to split.
 * @param sepStr - Separator String: The one character to split at.
 *
 * @returns The trimmed, non-empty pieces in order.
 *
 * @example
 * ```ts
 * splTopFun('0 calc( a, b ) 1', ' ')
 * // => [ '0', 'calc( a, b )', '1' ]
 * ```
 *
*/

const splTopFun = ( texStr : string, sepStr : string ) : string[] => { // What: Split Top Function. Why: A shadow's layers and terms are split at the top level only. How: This walks the text with a depth count and cuts at the separator when the depth is zero.


	const pieArr : string[] = []; // What: Piece Array. Why: The pieces are returned together. How: This collects each piece.

	let depNum = 0; // What: Depth Number. Why: Only a separator outside every parenthesis splits. How: This counts the open parentheses.

	let staNum = 0; // What: Start Number. Why: Each piece runs from the last cut. How: This holds where the current piece began.



	for ( const [ chaIndNum, chaStr ] of [ ...texStr ].entries() ) { // What: Character Loop. Why: Each character may open, close, or cut. How: This walks the characters with their index.


		if ( chaStr === '(' ) depNum++; // What: Open Count. Why: A parenthesis opens a group. How: This adds one.

		else if ( chaStr === ')' ) depNum--; // What: Close Count. Why: A parenthesis closes a group. How: This subtracts one.

		else if ( chaStr === sepStr && depNum === 0 ) { pieArr.push( texStr.slice( staNum, chaIndNum ) ); staNum = chaIndNum + 1; } // What: Cut. Why: A separator at the top level ends the piece. How: This saves the piece and starts the next after the separator.


	}



	pieArr.push( texStr.slice( staNum ) ); // What: Last Piece Push. Why: The text after the final cut is a piece too. How: This adds it.



	return pieArr.map( ( pieStr ) => pieStr.trim() ).filter( Boolean ); // What: Split Return. Why: The caller reads trimmed, non-empty pieces. How: This trims each piece and drops the empty ones.


};

// #endregion splTopFun



// #region shaValFun

/**
 * shaValFun = Shadow Value Function
 *
 * @summary
 * Writes a shadow token's value the way its comment should: each layer's
 * lengths at their computed values, a zero written as 0, the color left
 * out, and the layers joined by "plus". The sign is "=" only when every
 * length is exact, and "~=" otherwise, never a loose "about".
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param defObj - Definition Object: The shadow token's definition.
 *
 * @returns A promise that resolves with the sign and the layers' text, or
 *          null when a length doesn't resolve.
 *
 * @example
 * ```ts
 * await shaValFun(defMapObj.get('--ele-sma-sha')!)
 * // => { sigStr : '~=', valStr : '0 1.160px 2.035px' }
 * ```
 *
*/

const shaValFun = async ( defObj : TokDefTyp ) : Promise< { sigStr : string, valStr : string } | null > => { // What: Shadow Value Function. Why: A shadow's layers are quoted length by length. How: This splits the definition into layers and terms, evaluates each length, and joins the text.


	const layArr : string[] = []; // What: Layer Array. Why: Each layer is written apart and joined last. How: This collects each layer's text.

	let exaBoo = true; // What: Exact Boolean. Why: The sign is "=" only if no length was rounded. How: This starts true and turns false at the first rounded length.



	for ( const layStr of splTopFun( defObj.expStr, ',' ) ) { // What: Layer Loop. Why: A shadow is a comma-separated list of layers. How: This walks each layer's text.


		const lenArr : string[] = []; // What: Length Array. Why: A layer's lengths are written in order. How: This collects each length's text.


		for ( const terStr of splTopFun( layStr, ' ' ).filter( ( texStr ) => !texStr.startsWith( 'oklch(' ) ) ) { // What: Term Loop. Why: Every term but the color is a length. How: This walks the layer's terms, skipping the color.


			const valNum = await evaNumFun( twiExpFun( terStr ) ); // What: Value Number. Why: The length's pixels come from the browser. How: This evaluates the term's twin.


			if ( valNum === null ) return null; // What: Unresolved Guard. Why: A length that doesn't resolve can't be quoted. How: This gives up on the token.



			const fmtObj = fmtNumFun( valNum, 'px' ); // What: Format Object. Why: The length is written in the comment form. How: This formats it in pixels.

			if ( fmtObj.sigStr === '~=' ) exaBoo = false; // What: Rounded Mark. Why: One rounded length makes the whole value approximate. How: This clears the exact flag.

			lenArr.push( valNum === 0 ? '0' : fmtObj.valStr ); // What: Length Push. Why: A zero is written as a bare 0. How: This adds the zero or the formatted length.


		}



		layArr.push( lenArr.join( ' ' ) ); // What: Layer Push. Why: The layer joins the result. How: This adds its lengths joined by spaces.


	}



	return { sigStr : exaBoo ? '=' : '~=', valStr : layArr.join( ' plus ' ) }; // What: Shadow Return. Why: The caller needs the sign and the text. How: This returns them, with the layers joined by plus.


};

// #endregion shaValFun



// #region namResFun

const namResFun = ( expStr : string ) : string => expStr.replace( /var\(\s*(--[\w-]+)\s*\)/g, ( ...argArr : string[] ) => namResFun( defMapObj.get( argArr[ 1 ] )?.expStr ?? argArr[ 0 ] ) ); // What: Name Resolve Function. Why: A font stack that falls back to another token is quoted with that token's stack spelled out. How: This replaces each var() read with its definition's text, following reads inside it.

// #endregion namResFun



// #region colDynFun

/**
 * colDynFun = Color Dynamic Function
 *
 * @summary
 * Writes a color whose function reads a token or a calc in any numeric slot
 * (an alpha of a reciprocal power, say) the way "Fixed wording for derived
 * values" asks: each such slot resolved through the page and rounded to 3
 * decimals, the alpha moved out of the function as "@ <alpha> opacity". The
 * sign is "=" when no slot was rounded and "~=" when any was. A color with
 * only literal slots, or a function this doesn't read, gives null and is
 * quoted as authored.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param expStr - Expression String: The color's authored expression.
 *
 * @returns A promise that resolves with the sign and value text, or null
 *          when the color has nothing to resolve or a slot doesn't resolve.
 *
 * @example
 * ```ts
 * await colDynFun('oklch( 0 0 0 / var( --cdn-pow-011-rec ) )')
 * // => { sigStr : '~=', valStr : 'oklch( 0 0 0 ) @ 0.045 opacity' }
 * ```
 *
*/

const colDynFun = async ( expStr : string ) : Promise< { sigStr : string, valStr : string } | null > => { // What: Color Dynamic Function. Why: A color slot that reads a token has no number until the browser resolves it. How: This resolves each dynamic slot, rounds it, and writes the color with its alpha as an opacity.


	const matArr = expStr.trim().match( /^(oklch|oklab|lch|lab|rgb|hsl)\(\s*(.*?)\s*\)$/s ); // What: Match Array. Why: Only a color function with a plain slot list is read. How: This splits the function name from its inside.

	if ( !matArr || !/var\(|calc\(/.test( matArr[ 2 ] ) ) return null; // What: Dynamic Guard. Why: A color of literal slots is quoted as authored. How: This returns null for another form or a color with nothing to resolve.



	const parArr = splTopFun( matArr[ 2 ], '/' ); // What: Part Array. Why: The alpha follows a slash after the color slots. How: This splits the inside at its top-level slash.

	const sloArr = splTopFun( parArr[ 0 ], ' ' ); // What: Slot Array. Why: Each color slot is read on its own. How: This splits the color part at its top-level spaces.

	let rouBoo = false; // What: Rounded Boolean. Why: A rounded slot turns the sign to "~=". How: This turns true when any slot's rounding moved its value.



	const resFun = async ( slotStr : string ) : Promise< string | null > => { // What: Resolve Function. Why: A slot is a literal or something the browser resolves. How: This returns a literal as written and a dynamic slot as its rounded number.


		if ( !/var\(|calc\(/.test( slotStr ) ) return slotStr; // What: Literal Guard. Why: A literal slot needs no resolving. How: This returns it as written.



		const valNum = await evaNumFun( twiExpFun( slotStr ) ); // What: Value Number. Why: The browser resolves the slot. How: This evaluates the slot's twin.

		if ( valNum === null ) return null; // What: Unresolved Guard. Why: A slot that doesn't resolve has no value. How: This returns null.

		const fixStr = valNum.toFixed( 3 ); // What: Fixed String. Why: Comments quote 3 decimals. How: This rounds the value.

		if ( Math.abs( valNum - Number( fixStr ) ) > EXA_TOL_NUM * Math.max( 1, Math.abs( valNum ) ) ) rouBoo = true; // What: Rounded Flag. Why: A value that rounding moved takes "~=". How: This turns the flag on past the tolerance.



		return String( Number( fixStr ) ); // What: Slot Return. Why: The caller writes the number plainly. How: This returns the rounded number without trailing zeros.


	};



	const resArr = await Promise.all( sloArr.map( resFun ) ); // What: Resolved Array. Why: Every color slot is written together. How: This resolves each slot.

	const alpStr = parArr.length > 1 ? await resFun( parArr[ 1 ] ) : ''; // What: Alpha String. Why: The alpha is written as an opacity after the color. How: This resolves the alpha slot when there is one.

	if ( resArr.includes( null ) || alpStr === null ) return null; // What: Resolution Guard. Why: A slot that didn't resolve can't be quoted. How: This returns null.



	return { sigStr : rouBoo ? '~=' : '=', valStr : `${ matArr[ 1 ] }( ${ resArr.join( ' ' ) } )${ alpStr ? ` @ ${ alpStr } opacity` : '' }` }; // What: Color Return. Why: The caller needs the sign and the value text. How: This returns the function with its resolved slots and the opacity.


};

// #endregion colDynFun



// #region entTokFun

/**
 * entTokFun = Entry Token Function
 *
 * @summary
 * Builds the comment entry for one token read on its own: the token's
 * expanded name from its What label, then its sign and value as it renders.
 * A number resolves through the page and is written in its unit, with the
 * viewport width added for a viewport length. A shadow is written layer by
 * layer, and a color, easing curve, or font stack as authored after "=", a
 * color derived from another having no value that can be checked. A token
 * that can't be quoted gives the reason as text.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param tokStr - Token String: The custom property's name.
 * @param indNum - Index Number: Where the read sits in its line.
 * @param lenBoo - Length Boolean: Whether a unitless step is read as a
 *                 length, a rhythm step times 1rem in pixels.
 *
 * @returns A promise that resolves with the entry, or with the reason it
 *          can't be decided.
 *
 * @example
 * ```ts
 * await entTokFun('--fon-siz-bas', 0)
 * // => { indNum : 0, namStr : 'Font Size Base', sigStr : '=', ... }
 * ```
 *
*/

const entTokFun = async ( tokStr : string, indNum : number, lenBoo = false ) : Promise< ExpEntTyp | string > => { // What: Entry Token Function. Why: Every bare token read is quoted the same way. How: This reads the token's kind and builds its sign and value.


	const defObj = defMapObj.get( tokStr ); // What: Definition Object. Why: The name and expression come from the definition. How: This looks the token up.


	if ( !defObj || !defObj.namStr ) return 'token with no label name'; // What: Definition Guard. Why: A token with no definition or label name has nothing to quote. How: This gives the reason.

	if ( defObj.kinStr === 'empty' ) return 'empty token'; // What: Empty Guard. Why: A placeholder holds no value. How: This gives the reason.



	const dynObj = defObj.kinStr === 'color' && !defObj.expStr.includes( ' from ' ) ? await colDynFun( defObj.expStr ) : null; // What: Dynamic Color Object. Why: A color whose slots read tokens is quoted as resolved numbers. How: This resolves the color's slots, or gives null for any other token.

	if ( dynObj ) return { indNum, namStr : defObj.namStr, sigStr : dynObj.sigStr, tokStr, valStr : dynObj.valStr }; // What: Dynamic Color Return. Why: The resolved color carries its own sign. How: This returns the entry with that sign and value.



	if ( defObj.kinStr === 'color' || defObj.kinStr === 'easing' || defObj.kinStr === 'font' ) return { indNum, namStr : defObj.namStr, sigStr : '=', tokStr, valStr : defObj.expStr.includes( ' from ' ) ? null : defObj.kinStr === 'font' && /var\(\s*--fon-fam-/.test( defObj.expStr ) ? `${ defObj.expStr.split( ',' )[ 0 ].trim() }, then the main font` : namResFun( defObj.expStr ).replace( /\s+/g, ' ' ).trim() }; // What: Authored Return. Why: A color, curve, or font stack is quoted as written, with a font stack that falls back to the main font quoted as its first face then "then the main font", and a color derived from another has no value to check. How: This returns the authored text with any other var() read replaced by its definition, or null for a derived color.



	if ( defObj.kinStr === 'shadow' ) { // What: Shadow Branch. Why: A shadow is written layer by layer. How: This reads the layers' text.


		const shaObj = await shaValFun( defObj ); // What: Shadow Object. Why: The sign and layers come together. How: This evaluates each layer.

		return shaObj ? { indNum, namStr : defObj.namStr, sigStr : shaObj.sigStr, tokStr, valStr : shaObj.valStr } : 'shadow length unresolved'; // What: Shadow Return. Why: The caller needs the entry or the reason. How: This returns the entry, or the reason a length didn't resolve.


	}



	const uniStr = uniCacMap.get( tokStr ) ?? uniTokFun( tokStr, new Set() ); // What: Unit String. Why: The value is written in the token's unit. How: This reads the cached unit or works it out.

	const valNum = await evaNumFun( `var( ${ tokStr } )` ); // What: Value Number. Why: The browser resolves the token's twin. How: This evaluates a read of the token.


	if ( uniStr === 'und' || uniStr === 'mix' ) return "unit the comments don't quote"; // What: Unit Guard. Why: A percentage, angle, or mixed unit can't be quoted as one value. How: This gives the reason.

	if ( valNum === null ) return 'token unresolved'; // What: Unresolved Guard. Why: A token that doesn't resolve has no value. How: This gives the reason.



	const fmtObj = lenBoo && uniStr === '' ? fmtNumFun( valNum * rooPixNum, 'px' ) : fmtNumFun( valNum, uniStr ); // What: Format Object. Why: The value is written in the comment form, and a helper reads a rhythm step as a length. How: This formats the number with its unit, or the step times the root size in pixels when the caller reads a length.


	return { indNum, namStr : defObj.namStr, sigStr : fmtObj.sigStr, tokStr, valStr : fmtObj.valStr + ( defObj.expStr.includes( 'vw' ) ? ` @ ${ sepNumFun( String( VIE_WID_NUM ) ) }px width` : '' ) }; // What: Number Return. Why: A viewport length is only true at one width, which the comment names. How: This returns the entry, with the width noted for a viewport length.


};

// #endregion entTokFun



// #region parCalFun

/**
 * parCalFun = Parse Calc Function
 *
 * @summary
 * Parses a calc expression made of numbers with units, var() reads, the
 * four operators, and parentheses into a tree, with each node knowing its
 * parent, so a token's place in the arithmetic can be read. Any other text
 * in the expression (a keyword, a function) makes the parse fail.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param texStr - Text String: The calc expression's text.
 *
 * @returns The tree's root node, or null when the text isn't plain
 *          arithmetic.
 *
 * @example
 * ```ts
 * parCalFun('calc( var( --a ) * 1rem )')?.opeStr
 * // => '*'
 * ```
 *
*/

const parCalFun = ( texStr : string ) : CalNodTyp | null => { // What: Parse Calc Function. Why: Whether a unit multiplies a token depends on the expression's structure. How: This splits the text into tokens and parses them by operator precedence.


	const tokArr = [ ...texStr.matchAll( /calc\(|var\(\s*--[\w-]+\s*\)|\d*\.?\d+[a-z%]*|[()*/+-]/g ) ].map( ( matArr ) => matArr[ 0 ] ); // What: Token Array. Why: The parser reads one token at a time. How: This lists each calc opener, var read, number, and operator in order.


	if ( tokArr.join( '' ).replace( /\s/g, '' ).length !== texStr.replace( /\s/g, '' ).length ) return null; // What: Coverage Guard. Why: Text the tokens don't cover is something this parser doesn't understand. How: This gives up when the tokens hold fewer characters than the text.



	let posNum = 0; // What: Position Number. Why: The parser moves through the tokens. How: This holds the next token to read.



	const nodFun = ( opeStr : string, kidArr : CalNodTyp[], tokStr = '', valStr = '' ) : CalNodTyp => ( { kidArr, opeStr, parObj : null, tokStr, valStr } ); // What: Node Function. Why: Every node has the same shape. How: This builds a node with no parent yet.

	const facFun = () : CalNodTyp => { // What: Factor Function. Why: A factor is a number, a read, a negation, or a parenthesized sum. How: This reads the next token and builds its node.


		const curStr = tokArr[ posNum++ ]; // What: Current String. Why: The token decides the factor's kind. How: This reads it and moves on.


		if ( curStr === undefined ) throw new Error( 'end' ); // What: End Guard. Why: A factor can't be missing. How: This throws, which the caller turns into null.

		if ( curStr === '-' ) return nodFun( 'neg', [ facFun() ] ); // What: Negation Branch. Why: A leading minus negates the factor after it. How: This wraps the next factor.

		if ( curStr === '(' || curStr === 'calc(' ) { const inrObj = sumFun(); posNum++; return inrObj; } // What: Group Branch. Why: Parentheses hold a whole sum. How: This parses the sum and skips the closing parenthesis.

		if ( curStr.startsWith( 'var(' ) ) return nodFun( 'var', [], curStr.match( /--[\w-]+/ )![ 0 ] ); // What: Variable Branch. Why: A read is a leaf holding its token's name. How: This builds a leaf from the name in the read. // What: Non-Null Note. Why: The token pattern only matched a read with a name. How: The var alternative requires dashes and a name.


		return nodFun( 'num', [], '', curStr ); // What: Number Leaf. Why: Anything else is a number with its unit. How: This builds a leaf holding its text.


	};

	const proFun = () : CalNodTyp => { // What: Product Function. Why: Multiplication and division bind tighter than addition. How: This reads factors joined by those operators.


		let lefObj = facFun(); // What: Left Object. Why: The product grows leftward. How: This starts with the first factor.


		while ( tokArr[ posNum ] === '*' || tokArr[ posNum ] === '/' ) lefObj = nodFun( tokArr[ posNum++ ], [ lefObj, facFun() ] ); // What: Product Loop. Why: Each operator joins the product so far to the next factor. How: This builds a node per operator.


		return lefObj; // What: Product Return. Why: The caller needs the product's node. How: This returns it.


	};

	const sumFun = () : CalNodTyp => { // What: Sum Function. Why: Addition and subtraction join products. How: This reads products joined by those operators.


		let lefObj = proFun(); // What: Left Object. Why: The sum grows leftward. How: This starts with the first product.


		while ( tokArr[ posNum ] === '+' || tokArr[ posNum ] === '-' ) lefObj = nodFun( tokArr[ posNum++ ], [ lefObj, proFun() ] ); // What: Sum Loop. Why: Each operator joins the sum so far to the next product. How: This builds a node per operator.


		return lefObj; // What: Sum Return. Why: The caller needs the sum's node. How: This returns it.


	};

	const linFun = ( nodObj : CalNodTyp ) : void => nodObj.kidArr.forEach( ( kidObj ) => { kidObj.parObj = nodObj; linFun( kidObj ); } ); // What: Link Function. Why: A leaf climbs to its ancestors through parent links. How: This sets each child's parent, all the way down.



	try { // What: Parse Attempt. Why: A malformed expression throws partway. How: This builds the tree and links it.


		const rooObj = sumFun(); // What: Root Object. Why: The whole expression is one sum. How: This parses from the first token.

		linFun( rooObj ); // What: Link Call. Why: The tree needs its parent links. How: This links every node.

		return posNum === tokArr.length ? rooObj : null; // What: Complete Return. Why: Leftover tokens mean the parse missed something. How: This returns the tree only when every token was used.


	}

	catch { // What: Parse Failure. Why: A malformed expression can't be read. How: This returns null.


		return null; // What: Failure Return. Why: The caller treats the calc as undecidable. How: This returns null.


	}


};

// #endregion parCalFun



// #region lenFacFun

/**
 * lenFacFun = Length Factor Function
 *
 * @summary
 * Finds the length unit that multiplies a unitless token inside a calc: it
 * climbs from the token's leaf through its ancestors, and at the first
 * product whose other side is a literal length with a unit (1rem, 1em, or
 * 1px, with no token in it), returns that length's size and unit. A token
 * multiplied only by other tokens or plain numbers has no factor.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param leaObj - Leaf Object: The var leaf to climb from.
 *
 * @returns The multiplier and its unit, or null when no literal length
 *          multiplies the token.
 *
 * @example
 * ```ts
 * lenFacFun(leaObj)
 * // => { mulNum : 11, uniStr : 'px' }
 * ```
 *
*/

const lenFacFun = ( leaObj : CalNodTyp ) : { mulNum : number, uniStr : string } | null => { // What: Length Factor Function. Why: In a multi-token calc a rhythm step reads as pixels only where a literal rem or em multiplies it. How: This climbs the leaf's ancestors looking for a product with a literal length beside it.


	const lisFun = ( nodObj : CalNodTyp ) : CalNodTyp[] => [ nodObj, ...nodObj.kidArr.flatMap( lisFun ) ]; // What: List Function. Why: A product's other side is searched node by node. How: This lists a node and every node under it.



	for ( let curObj = leaObj; curObj.parObj; curObj = curObj.parObj ) { // What: Climb Loop. Why: The multiplying product can sit several levels above the leaf. How: This walks from the leaf to the root.


		const parObj = curObj.parObj; // What: Parent Object. Why: Only a product can lengthen the token. How: This reads the node's parent.


		if ( parObj.opeStr !== '*' ) continue; // What: Product Guard. Why: Sums and divisions don't give the token a unit. How: This skips every other parent.



		const sibArr = lisFun( parObj.kidArr.find( ( kidObj ) => kidObj !== curObj )! ); // What: Sibling Array. Why: The product's other side is searched for a literal length. How: This lists every node on the side the climb didn't come from. // What: Non-Null Note. Why: A product has two children. How: One of them is the node the climb came from.

		const numObj = sibArr.find( ( nodObj ) => nodObj.opeStr === 'num' && /^\d*\.?\d+(rem|em|px)$/.test( nodObj.valStr ) ); // What: Length Object. Why: A literal length beside the token gives it its unit. How: This finds a number leaf written with rem, em, or px.


		if ( !numObj || sibArr.some( ( nodObj ) => nodObj.opeStr === 'var' ) ) continue; // What: Literal Guard. Why: A side that reads another token isn't a plain unit factor. How: This skips a product with no literal length or with a token on its other side.



		const uniStr = numObj.valStr.match( /[a-z]+$/ )![ 0 ]; // What: Unit String. Why: The product's unit says how the token is written. How: This reads the letters ending the length. // What: Non-Null Note. Why: The pattern required a unit. How: The test above matched a length ending in letters.

		return { mulNum : parseFloat( numObj.valStr ) * ( uniStr === 'rem' ? rooPixNum : 1 ), uniStr : uniStr === 'em' ? 'em' : 'px' }; // What: Factor Return. Why: The caller multiplies the token by it. How: This returns the length's size in pixels or ems and its unit.


	}



	return null; // What: No Factor Return. Why: No literal length multiplies the token. How: This returns null.


};

// #endregion lenFacFun



// #region entTerFun

/**
 * entTerFun = Entry Term Function
 *
 * @summary
 * Builds the comment entries for one math term of a line: a bare var()
 * read, or a calc over tokens. A term that reads one token is quoted as a
 * whole, so the value is what the whole calc resolves to. A term that reads
 * several tokens quotes each token with its own value, a unitless step
 * lengthened where a literal rem or em multiplies it, as the codebase's
 * existing comments do. A term with a runtime part (a template variable)
 * needs no comment, and a clamp, min, max, viewport or percentage unit,
 * mixed units, or a calc too complex to parse gives the reason it can't be
 * decided.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param indNum - Index Number: Where the term starts in its line.
 * @param kinStr - Kind String: var, calc, or cla for a clamp, min, or max.
 * @param texStr - Text String: The term's text.
 *
 * @returns A promise that resolves with the entries, none for a term that
 *          needs no comment, or with the reason it can't be decided.
 *
 * @example
 * ```ts
 * await entTerFun(0, 'calc', 'calc( var( --ver-rhy-bas ) * 1rem )')
 * // => [ { namStr : 'Vertical Rhythm Base', sigStr : '~=', ... } ]
 * ```
 *
*/

const entTerFun = async ( indNum : number, kinStr : string, texStr : string ) : Promise< ExpEntTyp[] | string > => { // What: Entry Term Function. Why: Each term's tokens are quoted by how the term reads them. How: This lists the term's tokens and builds entries by the term's kind.


	const tokArr = [ ...new Set( [ ...texStr.matchAll( /var\(\s*(--[\w-]+)/g ) ].map( ( matArr ) => matArr[ 1 ] ).filter( ( tokStr ) => defMapObj.has( tokStr ) ) ) ]; // What: Token Array. Why: Only the project's own tokens are quoted. How: This lists each distinct token the term reads that has a definition.


	if ( texStr.includes( '${' ) || tokArr.length === 0 ) return []; // What: No Comment Guard. Why: A runtime step has no fixed value and a term with no token has nothing to quote. How: This returns no entries.

	if ( kinStr === 'cla' ) return 'clamp, min, or max'; // What: Fluid Guard. Why: A fluid value is quoted by its bounds, which this can't decide. How: This gives the reason.

	if ( /\d(vw|vh|vmin|vmax|%|cq[a-z]+)/.test( texStr ) || tokArr.some( ( tokStr ) => defMapObj.get( tokStr )!.expStr.includes( 'vw' ) ) && kinStr !== 'var' ) return 'viewport or percentage unit'; // What: Viewport Guard. Why: A value that depends on the screen has no one on-screen value in a calc. How: This gives the reason for a viewport length or percentage in a calc. // What: Non-Null Note. Why: Every name in the list has a definition. How: The list was filtered through the map.


	if ( kinStr === 'var' ) { // What: Bare Read Branch. Why: A bare read is quoted as the token itself. How: This builds the token's own entry.


		const bareArr : ExpEntTyp[] = []; // What: Bare Entry Array. Why: A read with a fallback token quotes both tokens. How: This collects one entry per token the read holds.


		for ( const [ bareIndNum, tokStr ] of tokArr.entries() ) { // What: Bare Token Loop. Why: Each token the read holds is quoted in order. How: This walks them with their index.


			const entObj = await entTokFun( tokStr, indNum + bareIndNum / 1000 ); // What: Entry Object. Why: The token's name, sign, and value come together. How: This builds the entry.


			if ( typeof entObj === 'string' ) return entObj; // What: Bare Undecided Guard. Why: A token that can't be quoted leaves the term incomplete. How: This gives the reason.

			bareArr.push( entObj ); // What: Bare Entry Push. Why: The token joins the term's entries. How: This adds its entry.


		}



		return bareArr; // What: Bare Return. Why: The caller needs the entries. How: This returns them.


	}



	if ( tokArr.some( ( tokStr ) => defMapObj.get( tokStr )!.kinStr !== 'number' ) ) return 'non-number token in a calc'; // What: Non-Number Guard. Why: A color, curve, or font inside arithmetic has no quoted value. How: This gives the reason. // What: Non-Null Note. Why: Every name in the list has a definition. How: The list was filtered through the map.


	if ( tokArr.length === 1 ) { // What: Single Token Branch. Why: A calc over one token is quoted as the whole term. How: This evaluates the whole calc.


		const defObj = defMapObj.get( tokArr[ 0 ] )!; // What: Definition Object. Why: The name comes from the definition. How: This looks the token up. // What: Non-Null Note. Why: The list holds only defined tokens. How: The list was filtered through the map.

		const uniStr = uniExpFun( texStr ); // What: Unit String. Why: The whole term is written in its own unit. How: This reads the units of the term's literals and token.

		const valNum = await evaNumFun( twiExpFun( texStr ) ); // What: Value Number. Why: The browser resolves the whole calc. How: This evaluates the term's twin.


		if ( uniStr === 'und' || uniStr === 'mix' ) return "unit the comments don't quote"; // What: Whole Term Guard. Why: A term with a unit the comments don't quote can't be quoted. How: This gives the reason.


		if ( valNum === null ) { // What: Unresolved Term Branch. Why: A calc holding something the page can't resolve, such as a safe-area inset, can still quote its token. How: This quotes the token on its own.


			const natObj = await entTokFun( tokArr[ 0 ], indNum ); // What: Natural Object. Why: The token's own name and value are what the comment can state. How: This builds the token's entry.


			return typeof natObj === 'string' ? natObj : [ natObj ]; // What: Natural Return. Why: The caller needs entries or the reason. How: This returns the entry in a list, or the reason.


		}



		const fmtObj = fmtNumFun( valNum, uniStr ); // What: Format Object. Why: The value is written in the comment form. How: This formats it with its unit.


		return [ { indNum, namStr : defObj.namStr, sigStr : fmtObj.sigStr, tokStr : tokArr[ 0 ], valStr : fmtObj.valStr } ]; // What: Whole Term Return. Why: The caller needs the entry. How: This returns it in a list.


	}



	const rooObj = parCalFun( texStr ); // What: Root Object. Why: Each token's place in the arithmetic decides its unit. How: This parses the calc.


	if ( !rooObj ) return 'calc too complex to parse'; // What: Parse Guard. Why: A calc this can't parse can't be read. How: This gives the reason.



	const leaArr : CalNodTyp[] = []; // What: Leaf Array. Why: Each token read is quoted in order. How: This collects the var leaves.

	const entArr : ExpEntTyp[] = []; // What: Entry Array. Why: The entries are returned together. How: This collects one entry per distinct token.

	const colFun = ( nodObj : CalNodTyp ) : void => { if ( nodObj.opeStr === 'var' ) leaArr.push( nodObj ); nodObj.kidArr.forEach( colFun ); }; // What: Collect Function. Why: The leaves are found by walking the tree in order. How: This adds a leaf and then visits its children.


	colFun( rooObj ); // What: Collect Call. Why: The leaf list needs filling. How: This walks the tree from the root.



	for ( const [ leaIndNum, leaObj ] of leaArr.entries() ) { // What: Leaf Loop. Why: Each token read is quoted with its own value. How: This walks the leaves with their index.


		if ( entArr.some( ( entObj ) => entObj.tokStr === leaObj.tokStr ) ) continue; // What: Repeat Guard. Why: A token is quoted once. How: This skips a token already listed.



		const defObj = defMapObj.get( leaObj.tokStr )!; // What: Definition Object. Why: The name comes from the definition. How: This looks the token up. // What: Non-Null Note. Why: The list holds only defined tokens. How: The leaves were read from the filtered token list's own reads.

		const natStr = uniCacMap.get( leaObj.tokStr ) ?? uniTokFun( leaObj.tokStr, new Set() ); // What: Natural Unit String. Why: A token written with a unit keeps it. How: This reads the cached unit or works it out.

		const tokNum = await evaNumFun( `var( ${ leaObj.tokStr } )` ); // What: Token Number. Why: The browser resolves the token alone. How: This evaluates a read of it.


		if ( natStr === 'und' || natStr === 'mix' || tokNum === null ) return "unit the comments don't quote"; // What: Token Guard. Why: A token with a bad unit or no result can't be quoted. How: This gives the reason.



		const lenObj = natStr === '' ? lenFacFun( leaObj ) : null; // What: Length Object. Why: A unitless step is lengthened where a literal rem or em multiplies it. How: This looks for that multiplier.

		const fmtObj = fmtNumFun( lenObj ? tokNum * lenObj.mulNum : tokNum, lenObj ? lenObj.uniStr : natStr ); // What: Format Object. Why: The token is written in the comment form. How: This formats its value, lengthened when a unit multiplies it.


		entArr.push( { indNum : indNum + leaIndNum / 1000, namStr : defObj.namStr, sigStr : fmtObj.sigStr, tokStr : leaObj.tokStr, valStr : fmtObj.valStr } ); // What: Entry Push. Why: The token joins the entries. How: This adds its entry, ordered after the term's start.


	}



	return entArr; // What: Multi Token Return. Why: The caller needs the entries. How: This returns them.


};

// #endregion entTerFun



// #region terLisFun

/**
 * terLisFun = Term List Function
 *
 * @summary
 * Finds the math terms in a line's code: each outermost calc, clamp, min,
 * or max, and each var() read that isn't inside one, wherever it sits (so a
 * calc inside translateX( ) or a var inside oklch( ) is found). A term runs
 * from its opening word to its matching closing parenthesis.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param codStr - Code String: The line's code with comments removed.
 *
 * @returns Each term's start, kind (var, calc, or cla), and text.
 *
 * @example
 * ```ts
 * terLisFun('margin : calc( var( --a ) * 1rem ) var( --b );')
 * // => [ { indNum : 9, kinStr : 'calc', texStr : 'calc( var( --a ) ...' } ]
 * ```
 *
*/

const terLisFun = ( codStr : string ) : { indNum : number, kinStr : string, texStr : string }[] => { // What: Term List Function. Why: Each term is quoted on its own. How: This scans for term openers and skips to each one's closing parenthesis.


	const terArr : { indNum : number, kinStr : string, texStr : string }[] = []; // What: Term Array. Why: The terms are returned together. How: This collects each term.

	let indNum = 0; // What: Index Number. Why: The scan moves along the code. How: This holds the next position to read.



	while ( indNum < codStr.length ) { // What: Scan Loop. Why: Every position may open a term. How: This runs to the end of the code.


		const opeArr = /^(calc|clamp|min|max|var)\(/.exec( codStr.slice( indNum ) ); // What: Opener Array. Why: A term starts with one of these words and a parenthesis. How: This matches the opener at the position.

		const preBoo = indNum > 0 && /[\w-]/.test( codStr[ indNum - 1 ] ); // What: Preceded Boolean. Why: A word that ends a longer name isn't an opener. How: This is true when a name character comes right before.


		if ( !opeArr || preBoo ) { indNum++; continue; } // What: Skip Branch. Why: Most positions open nothing. How: This moves one character on.



		let depNum = 0; // What: Depth Number. Why: The term ends at its own closing parenthesis. How: This counts open parentheses from the opener.

		let endNum = indNum + opeArr[ 0 ].length - 1; // What: End Number. Why: The scan finds where the term closes. How: This starts at the opener's parenthesis.


		for ( ; endNum < codStr.length; endNum++ ) { // What: Close Loop. Why: Each character may change the depth. How: This walks forward from the opener.


			if ( codStr[ endNum ] === '(' ) depNum++; // What: Depth Increase. Why: A parenthesis opens a group. How: This adds one.

			else if ( codStr[ endNum ] === ')' && --depNum === 0 ) break; // What: Depth Decrease. Why: The matching parenthesis ends the term. How: This subtracts one and stops at zero.


		}


		if ( endNum >= codStr.length ) break; // What: Unclosed Guard. Why: A term that never closes on this line can't be read. How: This stops the scan.



		terArr.push( { indNum, kinStr : opeArr[ 1 ] === 'var' ? 'var' : opeArr[ 1 ] === 'calc' ? 'calc' : 'cla', texStr : codStr.slice( indNum, endNum + 1 ) } ); // What: Term Push. Why: The term joins the result. How: This adds its start, kind, and text.

		indNum = endNum + 1; // What: Term Skip. Why: A term's inner reads belong to it. How: This moves past its closing parenthesis.


	}



	return terArr; // What: Term Return. Why: The caller reads every term. How: This returns them.


};

// #endregion terLisFun



// #region entLinFun

/**
 * entLinFun = Entry Line Function
 *
 * @summary
 * Builds every comment entry a line's code calls for, in code order and
 * with each token once. It reads the line's math terms, and in a script
 * also the rhythm, duration, and easing helper calls and the icon size
 * step with a literal step name, each quoted as its token. A duration
 * helper's name drops the scale word, since it serves both scales. A line
 * holding any term that can't be decided gives the reason instead.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param codStr - Code String: The line's code, comments removed.
 * @param extStr - Extension String: The file's extension, which decides
 *                 whether the helper calls are read.
 *
 * @returns A promise that resolves with the entries, or with the reason the
 *          line can't be decided.
 *
 * @example
 * ```ts
 * await entLinFun('const x = rhyPixFun( \'m02\' );', '.ts')
 * // => [ { namStr : 'Vertical Rhythm Base Minus 2', ... } ]
 * ```
 *
*/

const entLinFun = async ( codStr : string, extStr : string ) : Promise< ExpEntTyp[] | string > => { // What: Entry Line Function. Why: A line's comment is compared with every entry its code calls for. How: This collects the entries of each term and helper call and orders them by position.


	const entArr : ExpEntTyp[] = []; // What: Entry Array. Why: The entries are returned together. How: This collects every entry.


	for ( const terObj of terLisFun( codStr ) ) { // What: Term Loop. Why: Each term is quoted on its own. How: This walks the line's terms.


		const resArr = await entTerFun( terObj.indNum, terObj.kinStr, terObj.texStr ); // What: Result Array. Why: A term gives entries or the reason it can't be decided. How: This builds them.


		if ( typeof resArr === 'string' ) return resArr; // What: Undecided Guard. Why: One undecidable term leaves the line's expected comment incomplete. How: This gives the reason.


		entArr.push( ...resArr ); // What: Term Entries Push. Why: The term's entries join the line's. How: This adds them.


	}



	if ( extStr === '.ts' || extStr === '.tsx' ) { // What: Script Branch. Why: Only scripts call the helpers. How: This reads the helper calls and the icon size step.


		const calReg = /\b(rhyPixFun|durMilFun|motEasFun)\(\s*'([a-z0-9]+)'\s*\)|\bsizSteStr\s*[=:]\s*\{?\s*'([a-z0-9]+)'/g; // What: Call RegExp. Why: Each helper call with a literal step, and each icon size step, is quoted as a token. How: This matches the three helpers' calls and the size step prop or field.


		for ( const matArr of codStr.matchAll( calReg ) ) { // What: Call Loop. Why: Each call is one entry. How: This walks the matches.


			const tokStr = matArr[ 1 ] === 'durMilFun' ? `--dur-tra-${ matArr[ 2 ] }` : matArr[ 1 ] === 'motEasFun' ? `--mot-${ matArr[ 2 ] }-eas` : `--ver-rhy-${ matArr[ 2 ] ?? matArr[ 3 ] }`; // What: Token String. Why: Each helper reads one family of tokens. How: This builds the token's name from the helper and its step.


			if ( !defMapObj.has( tokStr ) ) continue; // What: Definition Guard. Why: A step with no token has nothing to quote. How: This skips it.



			const entObj = await entTokFun( tokStr, matArr.index, matArr[ 1 ] !== 'durMilFun' && matArr[ 1 ] !== 'motEasFun' ); // What: Entry Object. Why: The call is quoted as its token, and a rhythm helper or size step reads its token as a length. How: This builds the token's entry, as a length for the rhythm calls and the size step.


			if ( typeof entObj === 'string' ) return entObj; // What: Call Undecided Guard. Why: A call that can't be quoted leaves the line incomplete. How: This gives the reason.


			entArr.push( matArr[ 1 ] === 'durMilFun' ? { ...entObj, namStr : entObj.namStr.replace( /^Duration (Animation|Transition)/, 'Duration' ) } : entObj ); // What: Call Entry Push. Why: The duration helper serves both scales, so its name drops the scale word. How: This adds the entry, renamed for a duration call.


		}


	}



	const seeSet = new Set< string >(); // What: Seen Set. Why: A token is quoted once in a comment. How: This collects the names already listed.


	return entArr.sort( ( entOneObj, entTwoObj ) => entOneObj.indNum - entTwoObj.indNum ).filter( ( entObj ) => !seeSet.has( entObj.tokStr ) && seeSet.add( entObj.tokStr ) ); // What: Entry Line Return. Why: The comment lists the tokens in code order, each once. How: This orders the entries by position and keeps the first of each token.


};

// #endregion entLinFun



// #region cmpEntFun

/**
 * cmpEntFun = Compare Entry Function
 *
 * @summary
 * Compares the comment text a line has with the entries its code calls for.
 * The text is split into entries at each ", " that precedes a known token
 * name, since a font list has commas of its own. If the names differ in
 * their order only, that's an order issue, and any other difference in the
 * names is a name issue. With the names right, each entry's sign and value
 * are compared: "about" in place of a sign is loose-about, a wrong sign
 * with the right value is sign, a value that matches once its separators
 * are dropped is separator, and anything else is value. At most one issue
 * of each kind is returned.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param entArr - Entry Array: The entries the code calls for.
 * @param fouStr - Found String: The comment text the line has.
 *
 * @returns The issues found, none when the comment is right.
 *
 * @example
 * ```ts
 * cmpEntFun(entArr, 'Font Size Base ~= 11px')
 * // => [ { expStr : 'Font Size Base = 11px', kinStr : 'sign', ... } ]
 * ```
 *
*/

const cmpEntFun = ( entArr : ExpEntTyp[], fouStr : string ) : IssRecTyp[] => { // What: Compare Entry Function. Why: Every comment is judged against what its code resolves to. How: This splits the text into entries, compares the names, then each sign and value.


	const expStr = entArr.map( ( entObj ) => entObj.valStr === null ? entObj.namStr : `${ entObj.namStr } ${ entObj.sigStr } ${ entObj.valStr }`.trim() ).join( ', ' ); // What: Expected String. Why: Each issue prints what the comment should say. How: This writes each entry as its name, sign, and value and joins them.

	const pieArr = fouStr.split( namSplReg ); // What: Piece Array. Why: The found text is compared entry by entry. How: This splits it at each comma before a known name.

	const fouNamArr = pieArr.map( ( pieStr ) => namSorArr.find( ( namStr ) => pieStr === namStr || pieStr.startsWith( `${ namStr } ` ) || pieStr.startsWith( `${ namStr },` ) ) ?? '' ); // What: Found Name Array. Why: Each piece opens with a name, which is compared before its value. How: This finds the longest known name each piece starts with, or an empty string.

	const expNamArr = entArr.map( ( entObj ) => entObj.namStr ); // What: Expected Name Array. Why: The names are compared as a list. How: This lists each entry's name.

	const issMapObj = new Map< string, IssRecTyp >(); // What: Issue Map Object. Why: Only the first issue of each kind is reported. How: This maps a kind to its issue.

	const addFun = ( kinStr : string ) : void => { if ( !issMapObj.has( kinStr ) ) issMapObj.set( kinStr, { expStr, fouStr, kinStr } ); }; // What: Add Function. Why: Each kind is recorded once. How: This stores the issue unless its kind is already there.



	if ( fouNamArr.join( '|' ) !== expNamArr.join( '|' ) ) return [ { expStr, fouStr, kinStr : [ ...fouNamArr ].sort().join( '|' ) === [ ...expNamArr ].sort().join( '|' ) ? 'order' : 'name' } ]; // What: Name Guard. Why: With the wrong names the values can't be compared. How: This reports order when the same names come in another order, and name otherwise.



	for ( const [ entIndNum, entObj ] of entArr.entries() ) { // What: Entry Loop. Why: Each entry's sign and value are compared. How: This walks the entries with their index.


		const resStr = pieArr[ entIndNum ].slice( fouNamArr[ entIndNum ].length ).trim(); // What: Rest String. Why: What follows the name holds the sign and value. How: This takes the piece after its name.


		if ( entObj.valStr === null ) continue; // What: Name Only Guard. Why: A derived color has no value to check. How: This skips it.

		if ( entObj.valStr === '' ) { if ( resStr ) addFun( 'value' ); continue; } // What: Bare Name Branch. Why: A definition of a color, curve, or font states no value. How: This reports a value after the name.



		const matArr = resStr.match( /^(~=|=)\s+(.*)$/ ); // What: Match Array. Why: The sign and value are read apart. How: This matches a sign followed by the value.


		if ( !matArr ) { addFun( /^,?\s*about\b/.test( resStr ) ? 'loose-about' : 'sign' ); continue; } // What: Missing Sign Branch. Why: A value with no sign is either a loose "about" or a missing sign. How: This reports loose-about or sign.



		const fouSigStr = matArr[ 1 ]; // What: Found Sign String. Why: The sign is compared with the expected one. How: This reads the first capture.

		const fouValStr = matArr[ 2 ]; // What: Found Value String. Why: The value is compared with the expected one. How: This reads the second capture.

		const samBoo = fouValStr.replace( /,/g, '' ) === entObj.valStr.replace( /,/g, '' ); // What: Same Digits Boolean. Why: A difference of separators or sign alone is its own kind. How: This compares the values with their commas removed.


		if ( fouValStr === entObj.valStr || fouValStr.startsWith( `${ entObj.valStr }, or ` ) || fouValStr.startsWith( `${ entObj.valStr }, ` ) ) { if ( fouSigStr !== entObj.sigStr ) addFun( 'sign' ); } // What: Same Value Branch. Why: The right value can carry the wrong sign, and a trailing note (another layout's value, or how a derived color differs) is allowed. How: This reports a sign issue only.

		else if ( fouSigStr !== entObj.sigStr ) addFun( samBoo ? 'sign' : 'value' ); // What: Sign Branch. Why: A different sign with different digits is a value issue as well. How: This reports sign when only the sign differs, and value otherwise.

		else addFun( samBoo ? 'separator' : 'value' ); // What: Separator Branch. Why: The same digits written differently differ in separators only. How: This reports separator or value.


	}



	return [ ...issMapObj.values() ]; // What: Compare Return. Why: The caller prints each issue. How: This returns the issues in the order found.


};

// #endregion cmpEntFun



// #region issLisFun

/**
 * issLisFun = Issue List Function
 *
 * @summary
 * Finds the issues on one line of code and its comments. It picks the
 * line's token comment, the one that isn't a What label and holds the first
 * expected name (or any known name), and compares it with the entries. A
 * line with no such comment is a missing issue.
 *
 * @author z4nta0 <https://github.com/z4nta0>
 *
 * @param entArr - Entry Array: The entries the line's code calls for.
 * @param comArr - Comment Array: The line's comment texts.
 *
 * @returns The issues found, none when the comment is right.
 *
 * @example
 * ```ts
 * issLisFun(entArr, [ 'Font Size Base = 11px' ])
 * // => []
 * ```
 *
*/

const issLisFun = ( entArr : ExpEntTyp[], comArr : string[] ) : IssRecTyp[] => { // What: Issue List Function. Why: Each line's token comment is judged on its own. How: This picks the token comment and compares it, or reports it missing.


	const celArr = comArr.filter( ( comStr ) => comStr && !comStr.startsWith( 'What:' ) ); // What: Candidate Array. Why: A What label isn't a token comment. How: This keeps the comments that don't start with What.

	const fouStr = celArr.find( ( comStr ) => comStr.includes( entArr[ 0 ].namStr ) ) ?? celArr.find( ( comStr ) => namSorArr.some( ( namStr ) => comStr.includes( namStr ) ) ) ?? ''; // What: Found String. Why: A line can hold design notes beside its token comment. How: This takes the comment holding the first expected name, or any known name, or an empty string.



	if ( /, set (by|inline)\b|falling back to/.test( fouStr ) && !namSorArr.some( ( namStr ) => fouStr.startsWith( namStr ) ) ) return [ { expStr : '', fouStr, kinStr : 'skip' } ]; // What: Component Note Guard. Why: A component property's comment opens with its own name and has its own wording, set by its parent and falling back to a token, which this can't judge. How: This returns a skip marker the caller counts.

	if ( !fouStr ) return [ { expStr : entArr.map( ( entObj ) => entObj.valStr === null ? entObj.namStr : `${ entObj.namStr } ${ entObj.sigStr } ${ entObj.valStr }` ).join( ', ' ), fouStr : '', kinStr : 'missing' } ]; // What: Missing Return. Why: A line that reads a token has to quote it. How: This reports a missing comment with the expected text.



	return cmpEntFun( entArr, fouStr ); // What: Issue Return. Why: The caller prints what differs. How: This compares the text with the entries.


};

// #endregion issLisFun



const undAddFun = ( reaStr : string, locStr : string ) : void => { undLocMap.set( reaStr, [ ...undLocMap.get( reaStr ) ?? [], locStr ] ); }; // What: Undecided Add Function. Why: A line that can't be judged is counted under its reason with where it is. How: This appends the location to the reason's list.

// #endregion Helpers



// #region Module Init



broLauObj = await plaModObj.chromium.launch(); // What: Browser Launch. Why: Chromium resolves the token expressions. How: This launches the project's own Chromium headless.

evaPagObj = await broLauObj.newPage( { viewport : { height : 1080, width : VIE_WID_NUM } } ); // What: Page Open. Why: The twin definitions and the probe live on one page, whose width sets what a vw length resolves to. How: This opens a page at the viewport width the comments quote.


await evaPagObj.setContent( `<style>:root{${ defResObj.defArr.filter( ( defObj ) => defObj.expStr ).map( ( defObj ) => `${ defObj.tokStr } : ${ twiExpFun( defObj.expStr ) };` ).join( '' ) }}</style><div id="pro"></div>` ); // What: Twin Page Content. Why: Each token is read through its unitless twin, so every calc resolves to one number. How: This writes every definition with its lengths turned into numbers, and the probe element.

await evaPagObj.evaluate( ( senNum : number ) => CSS.registerProperty( { inherits : false, initialValue : String( senNum ), name : '--pr', syntax : '<number>' } ), SEN_VAL_NUM ); // What: Probe Registration. Why: A registered number property computes to a typed number at full precision. How: This registers the probe property with the sentinel as its initial value.



const issLisObj : { filPatStr : string, issObj : IssRecTyp, linNum : number }[] = []; // What: Issue List Object. Why: The findings are printed and counted together. How: This collects each finding with its file and line.

const READ_REG = /var\(\s*--|\b(?:rhyPixFun|durMilFun|motEasFun)\(|\bsizSteStr\b/; // What: Read RegExp. Why: Only a line that reads a token needs a comment. How: This matches a var() read, a helper call, or the size step name.



for ( const filPatStr of filLisArr ) { // What: File Loop. Why: Every file's lines are checked. How: This walks the file list in git's order.


	const extStr = extname( filPatStr ); // What: Extension String. Why: The file's kind decides how its lines are read. How: This reads the extension.

	const recArr = filPatStr === styPatStr ? styRecArr : scaFilFun( readFileSync( join( rooDirStr, filPatStr ), 'utf8' ), extStr ); // What: Record Array. Why: Each line's code and comments are read apart. How: This reuses the stylesheet's scan or scans the file.


	for ( const [ recIndNum, recObj ] of recArr.entries() ) { // What: Line Loop. Why: Each line is judged on its own. How: This walks the records with their index.


		const inrBoo = filPatStr === styPatStr && recObj.linNum > defResObj.staNum && recObj.linNum < defResObj.endNum; // What: Inside Root Boolean. Why: The definitions inside :root are checked against their own labels, not as reads. How: This is true for a line of the global stylesheet between the :root rule's first and last lines.


		if ( inrBoo ) { // What: Definition Branch. Why: A definition's What label states its own value. How: This compares the label with what the token resolves to.


			const defObj = defResObj.defArr.find( ( defLinObj ) => defLinObj.linNum === recObj.linNum ); // What: Definition Object. Why: Only a line that defines a token is checked. How: This finds the definition on the line.


			if ( !defObj || defObj.kinStr === 'empty' ) continue; // What: Definition Guard. Why: A line that defines nothing, or an empty placeholder, has nothing to check. How: This skips it.



			if ( !defObj.labStr ) { issLisObj.push( { filPatStr, issObj : { expStr : 'a What label', fouStr : '', kinStr : 'missing' }, linNum : recObj.linNum } ); continue; } // What: Missing Label Branch. Why: Every token states its value in a What label. How: This records the missing label.



			const entObj = await entTokFun( defObj.tokStr, 0 ); // What: Entry Object. Why: The label is compared with the token's resolved entry. How: This builds the entry.


			if ( typeof entObj === 'string' ) { undAddFun( entObj, `${ filPatStr }:${ recObj.linNum }` ); continue; } // What: Undecided Branch. Why: A definition that can't be quoted is counted, not guessed. How: This counts its reason with its location.



			const expNamStr = famNamFun( defObj.tokStr ) || defObj.namStr; // What: Expected Name String. Why: A scale token's label opens with the words its property name expands to. How: This expands the name, or keeps the label's own for a token outside the scale families.

			const defEntObj = { ...entObj, namStr : expNamStr, valStr : defObj.kinStr === 'color' || defObj.kinStr === 'easing' || defObj.kinStr === 'font' ? '' : entObj.valStr }; // What: Definition Entry Object. Why: A color, curve, or font stack leaves its label as the bare name. How: This renames the entry and empties the value of those kinds.


			for ( const issObj of cmpEntFun( [ defEntObj ], defObj.labStr ) ) issLisObj.push( { filPatStr, issObj, linNum : recObj.linNum } ); // What: Definition Issue Loop. Why: Each difference is a finding. How: This records each issue the comparison returns.


			continue; // What: Definition Continue. Why: A definition line isn't also a read. How: This starts the next line.


		}



		if ( filPatStr === styPatStr && recObj.linNum >= defResObj.staNum && recObj.linNum <= defResObj.endNum ) continue; // What: Rule Edge Guard. Why: The :root rule's own first and last lines read nothing. How: This skips them.

		if ( !READ_REG.test( recObj.codStr ) ) continue; // What: Read Guard. Why: Only a line that reads a token needs a comment. How: This skips every other line.



		let codStr = recObj.codStr; // What: Code String. Why: A wrapped stylesheet declaration reads across lines. How: This starts with the line's own code.

		const comArr = [ ...recObj.comArr ]; // What: Comment Array. Why: The comment can sit on the declaration's last line. How: This starts with the line's own comments.


		if ( extStr !== '.ts' && extStr !== '.tsx' ) { // What: Wrapped Declaration Branch. Why: A stylesheet value with unbalanced parentheses continues on the next line. How: This joins the following lines until the parentheses balance.


			for ( let nexIndNum = recIndNum + 1; nexIndNum < Math.min( recIndNum + 12, recArr.length ) && ( codStr.match( /\(/g ) ?? [] ).length > ( codStr.match( /\)/g ) ?? [] ).length; nexIndNum++ ) { // What: Join Loop. Why: Each following line may close the value. How: This adds up to 11 lines while more parentheses are open than closed.


				codStr += ` ${ recArr[ nexIndNum ].codStr }`; // What: Code Join. Why: The value's text continues. How: This appends the next line's code.

				comArr.push( ...recArr[ nexIndNum ].comArr ); // What: Comment Join. Why: The declaration's comment can sit on a later line. How: This adds the next line's comments.


			}


		}



		const resObj = await entLinFun( codStr, extStr ); // What: Result Object. Why: The line's code gives its expected entries or the reason they can't be decided. How: This builds them.


		if ( typeof resObj === 'string' ) { undAddFun( resObj, `${ filPatStr }:${ recObj.linNum }` ); continue; } // What: Undecided Branch. Why: A line with a term this can't decide is counted, not guessed. How: This counts its reason with its location.

		if ( resObj.length === 0 ) continue; // What: No Entry Guard. Why: A read of a runtime step or an unknown token needs no comment. How: This skips the line.



		for ( const issObj of issLisFun( resObj, comArr ) ) { // What: Read Issue Loop. Why: Each difference is a finding. How: This records each issue the comparison returns, and counts a component note apart.


			if ( issObj.kinStr === 'skip' ) undAddFun( 'component property note', `${ filPatStr }:${ recObj.linNum }` ); // What: Skip Count. Why: A component note is counted, not judged. How: This adds its location to the reason's list.

			else issLisObj.push( { filPatStr, issObj, linNum : recObj.linNum } ); // What: Finding Push. Why: Any other issue is a finding. How: This records it with its file and line.


		}


	}


}



await broLauObj.close(); // What: Browser Close. Why: Chromium shouldn't outlive the run. How: This closes the browser this script launched.


const kinCouMap = new Map< string, number >(); // What: Kind Count Map. Why: The run ends with how many findings each kind has. How: This maps a kind to its count.



for ( const lisObj of issLisObj ) { // What: Print Loop. Why: Each finding is one line. How: This walks the findings in file and line order.


	console.log( `${ lisObj.filPatStr }:${ lisObj.linNum } - ${ lisObj.issObj.kinStr } - ${ lisObj.issObj.fouStr } - ${ lisObj.issObj.expStr }` ); // What: Finding Print Call. Why: The reader fixes each finding by its location. How: This prints the path, line, kind, found text, and expected text.

	kinCouMap.set( lisObj.issObj.kinStr, ( kinCouMap.get( lisObj.issObj.kinStr ) ?? 0 ) + 1 ); // What: Kind Count Set. Why: The count by kind comes from the printed findings. How: This adds one.


}



for ( const [ kinStr, couNum ] of kinCouMap ) console.log( `${ couNum.toLocaleString( 'en-US' ) } ${ kinStr } finding(s)` ); // What: Kind Print Loop. Why: The reader sees which kinds dominate. How: This prints each kind's count.

for ( const [ reaStr, locArr ] of undLocMap ) console.log( `${ locArr.length.toLocaleString( 'en-US' ) } line(s) not decided: ${ reaStr } (first: ${ locArr.slice( 0, 3 ).join( ', ' ) })` ); // What: Undecided Print Loop. Why: The reader sees what this check could not judge and where to look. How: This prints each reason's count with its first three locations.


console.log( `${ issLisObj.length.toLocaleString( 'en-US' ) } token comment finding(s)` ); // What: Total Print Call. Why: The reader sees the overall count. How: This prints the number of findings.

process.exitCode = issLisObj.length > 0 ? 1 : 0; // What: Exit Code Set. Why: A run that found something fails, like the other checkers. How: This sets 1 when there are findings, and 0 otherwise.

// #endregion Module Init


