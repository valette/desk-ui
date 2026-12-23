/**
 * ============================================================================
 * desk.FileBrowser2
 * ============================================================================
 * A file browser with exactly the same functionalities as desk.FileBrowser,
 * plus two display types that replace the classical expandable tree :
 * an "icon" grid and a "list" view.
 *
 * The GNOME-Files-like header bar lets you switch between the two display
 * types and navigate :
 *    [Back] [Forward] [Refresh]  <location bar>  [ View ]
 *
 * The location bar shows the current directory as clickable breadcrumb
 * segments (the folders of the path, separated by a ">") : clicking one
 * jumps to that directory, middle- or right-clicking one opens it in a
 * new window. Clicking the empty space right of the segments (or the "v"
 * arrow) switches the bar to a plain text field for typing a directory
 * path (Enter navigates there, Esc cancels). The Back / Forward buttons
 * walk the navigation history like a web browser. Each history entry also
 * recalls the vertical scroll position the directory was last shown at.
 * The single button at
 * the bar's right end toggles between the two display types. In very
 * narrow windows the location bar scrolls horizontally instead of
 * forcing a minimum width on the header bar.
 *
 *   - Icon display : the contents of the current directory are shown as a
 *     wrapping grid of icons (folders are entered by double-clicking them
 *     or opened in a new window with a middle ("mouse wheel") click). File
 *     names are centered under the icons and wrap on up to four lines (a
 *     truncated name reveals the full one in a tooltip). A filter bar is
 *     stuck at the bottom of the right-hand column, under the icon grid.
 *     The header bar only spans this right-hand column, while the "Places"
 *     sidebar fills the whole window height ; the filter filters folders
 *     as well as files and the [Refresh] button re-reads the current
 *     directory. The sidebar is separated from the file list by a split
 *     pane : drag the splitter to resize it, or collapse it with the
 *     arrow at the right end of the "Places" header (or a double-click
 *     on the splitter). While collapsed, a slim "Places" tab pinned at
 *     the left edge of the window brings the sidebar back.
 *   - List display : the contents of the current directory are shown as a
 *     flat virtual list (only the visible rows are realized), with three
 *     columns : name, size and modification date. Clicking a column header
 *     sorts the files by that column (ascending, clicking again reverses
 *     the order, folders always stay on top). Double-clicking a folder
 *     enters it, middle-clicking it opens it in a new window,
 *     double-clicking a file opens it.
 *
 * Both display types react the same way to a middle mouse button click on
 * a folder : the folder opens in a new standalone file browser window, and
 * the browser autoscroll that would normally be triggered is suppressed.
 *
 * Usage :
 *   var browser = new desk.FileBrowser2("data");        // embedded widget
 *   var browser = new desk.FileBrowser2("data", true);  // standalone window
 *
 * The display type can also be set programmatically :
 *   browser.setDisplayType("icon"); // or "list"
 *   browser.getDisplayType();
 *
 * Load it in DESK by opening this file in the file browser and executing it
 * (double-clicking a *.js file when permissions allow), or by requiring it
 * from code/init.js, then simply use the class from the console or any script.
 *
 * @ignore (async.*)
 * @ignore (_.indexOf)
 * @ignore (_.throttle)
 * @ignore (_.some)
 * @ignore (_.find)
 * @ignore (_.uniq)
 * ============================================================================
 */

qx.Class.define("desk.FileBrowser2",
{
	extend : qx.ui.container.Composite,

	/**
	* Creates a new file browser
	* @param baseDir {String} directory to browse. Defaults to "data"
	* @param standAlone {bool} defines whether the container should be
	* embedded in a window or not (default : false).
	*/
	construct : function(baseDir, standAlone) {
		baseDir = baseDir || "data";
		if (baseDir.substr(-1) === '/') {
			baseDir = baseDir.substr(0, baseDir.length - 1);
		}

		this.base(arguments);
		this.__fileBrowsers.push(this);

		// while a context menu is open it covers the empty view space below
		// the icons and swallows right clicks (see
		// {@link #__onDocumentContextmenu}) : catch them at the document
		// level so that a right click on empty view space always deselects
		qx.event.Registration.addListener(
			window.document.documentElement, "contextmenu",
			this.__onDocumentContextmenu, this, true);

		this.setLayout(new qx.ui.layout.VBox(8));
		this.__standAlone = standAlone || false;

		this.__actionCallbacks = [];
		this.__actionNames = [];

		// pool of reusable icon cell widgets (per instance, not shared)
		this.__iconCellPool = [];
		// pool of reusable list row widgets (per instance, not shared)
		this.__listCellPool = [];

		// current display type ("icon" or "list"), defaults to icon
		this.__displayType = "icon";
		// selection for the icon view (array of file models) ; the anchor
		// marks the reference item for shift+click range selection
		this.__iconSelection = [];
		this.__iconSelectionAnchor = null;
		// selection for the list view, same convention as the icon view
		this.__listSelection = [];
		this.__listSelectionAnchor = null;

		// ------------------------------------------------------------------
		// icon view : a virtual grid of icons
		// ------------------------------------------------------------------
		this.__createIconView();

		// ------------------------------------------------------------------
		// list view : a flat virtual list (name / size / modification date)
		// ------------------------------------------------------------------
		this.__createListView();

		// ------------------------------------------------------------------
		// layout : body( sidebar | column(toolbar, stack(iconView, listView),
		//                                 filter) )
		// ------------------------------------------------------------------
		this.__createToolBar();

		this.__createFilter();

		this.__stack = new qx.ui.container.Stack();
		this.__stack.add(this.__iconScrollerPane);
		this.__stack.add(this.__listView);

		if (this.__standAlone) {
			// GNOME-Files-like layout : a "Places" sidebar on the left that
			// spans the whole height of the window, and on the right a
			// column holding the header bar (which thus only spans the file
			// list, not the sidebar), the view (icon grid / list) and the
			// filter bar stuck at the bottom, under the view. The two parts
			// are separated by a split pane : the sidebar can be resized by
			// dragging the splitter, and collapsed with the arrow at the
			// right end of the "Places" header (or a double-click on the
			// splitter). The surrounding Dock holds a slim "Places" tab that
			// is pinned at the left edge of the window whenever the sidebar
			// is collapsed, giving a visible handle to restore it.
			var body = new qx.ui.splitpane.Pane("horizontal");
			var right = new qx.ui.container.Composite();
			right.setLayout(new qx.ui.layout.VBox(0));
			right.add(this.__toolBar);
			right.add(this.__stack, {flex : 1});
			right.add(this.__filterBox);
			this.__sidebar = this.__getShortcutsContainer();
			body.add(this.__sidebar, 0);
			body.add(right, 1);
			// double-clicking the splitter also folds the sidebar away
			body.getBlocker().addListener("dbltap", function () {
				this.__setSidebarVisible(!this.__sidebarVisible);
			}, this);
			var dock = new qx.ui.container.Composite();
			dock.setLayout(new qx.ui.layout.Dock());
			// the slim "Places" tab : a full-height strip pinned on the west
			// (left) edge, shown only while the sidebar is collapsed
			var tab = this.__sidebarTab = new qx.ui.container.Composite();
			tab.set({
				width : 30,
				backgroundColor : "#f2f1ef",
				decorator : new qx.ui.decoration.Decorator().set({
					widthRight : 1,
					style : "solid",
					color : "#d5d4d2"
				})
			});
			var tabLayout = new qx.ui.layout.VBox(0);
			tab.setLayout(tabLayout);
			var tabButton = new qx.ui.toolbar.Button(null,
				"icon/22/actions/go-next.png");
			tabButton.set({
				margin : [10, 0],
				width : 28,
				height : 28,
				alignX : "center",
				toolTipText : "Show the Places sidebar"
			});
			tabButton.addListener("execute", function () {
				this.__setSidebarVisible(true);
			}, this);
			// the arrow sits at the top of the strip, where the "Places"
			// header would be ; the spacer fills the rest of the height
			tab.add(tabButton, {flex : 0});
			tab.add(new qx.ui.core.Spacer(), {flex : 1});
			tab.exclude();
			dock.add(tab, {edge : "west"});
			dock.add(body, {edge : "center"});
			this.add(dock, {flex : 1});
		} else {
			this.add(this.__toolBar);
			this.add(this.__stack, {flex : 1});
		}

		// add root directory
		this.updateRoot(baseDir);

		this.setFileHandler(this.__defaultFileHandler);
		desk.Actions.init(this.__createDefaultStaticActions, this);

		if (this.__standAlone) {
			// fit the available viewport width (the DESK pane can be narrow),
			// up to a comfortable 760px so the sidebar + icon grid stay usable
			var availWidth = (typeof window !== "undefined" && window.innerWidth) ?
				window.innerWidth : 760;
			var winWidth = Math.min(760, Math.max(480, availWidth - 4));

			var win = this.__window = new qx.ui.window.Window();
			win.set({ShowMinimize : false,
				layout : new qx.ui.layout.VBox(),
				caption : this.__baseDir,
				width : winWidth,
				height : 620
			});
			win.add(this, {flex : 1});
			win.addListener('close', function () {
				this.destroy();
				win.destroy();
			}, this);
			win.open();
		}

		// show the default display type
		this.__setView(this.__displayType);
	},

	destruct : function() {

		desk.Actions.getInstance().removeListenerById( this.__actionListener );
		qx.event.Registration.removeListener(
			window.document.documentElement, "contextmenu",
			this.__onDocumentContextmenu, this, true);
		if ( this.__standAlone ) this.__window.destroy();
		if ( this.__listLayer ) this.__listLayer.dispose();
		if ( this.__listView ) this.__listView.dispose();
		if ( this.__listCellPool ) {
			while (this.__listCellPool.length) {
				this.__listCellPool.pop().dispose();
			}
		}
		if ( this.__filterBox && !this.__filterBox.getLayoutParent() ) {
			this.__filterBox.dispose();
		}
		if ( this.__iconLayer ) this.__iconLayer.dispose();
		if ( this.__iconScroller ) this.__iconScroller.dispose();
		if ( this.__iconCellPool ) {
			while (this.__iconCellPool.length) {
				this.__iconCellPool.pop().dispose();
			}
		}

		qx.util.DisposeUtil.destroyContainer(this);
		for (var i = 0; i < this.__fileBrowsers.length; i++) {
			if (this.__fileBrowsers[i] === this) {
				this.__fileBrowsers.splice(i, 1);
				return;
			}
		}
	},

	members : {
		__displayHiddenFiles : false,
		__actionListener: null, // listens for action updates;

		// ------------------------------------------------------------------
		// icon view members
		// ------------------------------------------------------------------
		__iconScroller : null,
		__iconLayer : null,
		__iconColumns : 1,
		__iconCellWidth : 110,
		__iconCellHeight : 170,
		__iconDecorators : null,
		__iconSelection : null,
		__iconSelectionAnchor : null,
		__iconCellPool : null,
		__iconLabelCache : null,

		// ------------------------------------------------------------------
		// list view members
		// ------------------------------------------------------------------
		__listView : null,      // header + scroller, the widget put in the stack
		__listHeader : null,
		__listScroller : null,
		__listLayer : null,
		__listCellProvider : null,
		__listCellPool : null,
		__listSelection : null,
		__listSelectionAnchor : null,
		__listDecorators : null,
		__listRowHeight : 28,
		__listSizeColumnWidth : 90,
		__listDateColumnWidth : 155,
		// list sort state : the active column key ("name", "size" or
		// "date") and the direction. Folders are always displayed first,
		// regardless of the direction. Clicking a column header sorts by
		// that column, clicking the active one again toggles the order.
		__listSortKey : "name",
		__listSortAscending : true,
		__listNameHeader : null,
		__listSizeHeader : null,
		__listDateHeader : null,
		// the scrollers are wrapped in canvases so the selection-summary
		// chip can float over the bottom right corner of the active view
		__listScrollerPane : null,
		__listSelectionOverlay : null,
		__iconScrollerPane : null,
		__iconSelectionOverlay : null,
		// multiplier applied to the mouse wheel delta in both views (see
		// __accelerateWheelScroll); 4 => one notch scrolls ~3 list rows
		__wheelSpeedFactor : 4,

		/**
		* Makes mouse wheel scrolling faster. qooxdoo converts one wheel
		* notch into a small roll delta (~22-36 px, i.e. roughly one 28 px
		* list row at the most), and icon grid rows are several times
		* taller than list rows, so browsing large directories with the
		* wheel feels very slow. The stock scroll-area wheel handler is
		* registered as a plain "roll" listener when the scroller is
		* constructed, so replacing the _onRoll property alone would have
		* no effect : the registered listener is swapped for a wrapper that
		* scales the delta before applying it. The delta object is created
		* fresh for every native wheel event, so scaling it in place is
		* safe (no state leaks to later events).
		* @param scroller {qx.ui.virtual.core.Scroller} scroller to accelerate
		*/
		__accelerateWheelScroll : function(scroller) {
			var factor = this.__wheelSpeedFactor;
			if (factor <= 1) {
				return;
			}
			var original = scroller._onRoll; // the MRoll._onRoll registered at construction
			scroller.removeListener("roll", original, scroller);
			scroller._onRoll = function (e) {
				var delta = e.getDelta();
				if (delta.y) {
					delta.y = delta.y * factor;
				}
				if (delta.x) {
					delta.x = delta.x * factor;
				}
				original.call(this, e);
			};
			scroller.addListener("roll", scroller._onRoll, scroller);
		},

		/**
		* Creates a selection-summary chip : a small dark rounded label
		* ("3 files selected \u00b7 16.7 MB") that floats over the bottom
		* right corner of the active view. pointer-events:none lets clicks
		* fall through to the icons / rows underneath.
		* @return {qx.ui.basic.Label} the configured chip (initially excluded)
		*/
		__createSelectionOverlay : function() {
			var overlay = new qx.ui.basic.Label("");
			overlay.set({
				visibility : "excluded",
				padding : [4, 10],
				textColor : "#ffffff",
				decorator : new qx.ui.decoration.Decorator().set({
					backgroundColor : "#333333",
					radius : 5
				})
			});
			overlay.getContentElement().setStyle("pointerEvents", "none");
			return overlay;
		},

		/**
		* Creates the icon view : a virtual grid (qx.ui.virtual.core.Scroller
		* + qx.ui.virtual.layer.WidgetCell). This browser itself acts as the
		* cell provider (getCellWidget / poolCellWidget).
		*/
		__createIconView : function() {
			this.__iconScroller = new qx.ui.virtual.core.Scroller(
				1, 1, this.__iconCellHeight, this.__iconCellWidth);
			// accept drops anywhere in the icon view
			this.__iconScroller.setDroppable(true);
			this.__iconScroller.addListener("drop", this.__onDrop, this);
			// prevent the native browser context menu on the grid
			this.__iconScroller.addListener("contextmenu", function (e) {
				if (e.preventDefault) e.preventDefault();
			});

			this.__iconLayer = new qx.ui.virtual.layer.WidgetCell(this);
			this.__iconScroller.getPane().addLayer(this.__iconLayer);

			var pane = this.__iconScroller.getPane();
			pane.addListener("cellTap", this.__onIconTap, this);
			pane.addListener("cellDbltap", this.__onIconDbltap, this);
			pane.addListener("cellContextmenu", this.__onIconContextmenu, this);
			pane.addListener("resize", this.__updateIconLayout, this);
			// middle click ("mouse wheel click") : qooxdoo only synthesizes
			// tap gestures for the primary button, so a middle click never
			// reaches cellTap ; this "click" listener (qooxdoo re-fires
			// auxclick as click for the middle button) opens the folder in
			// a new window instead
			pane.addListener("click", function (e) {
				this.__onCellMiddleClick(e, "icon");
			}, this);
			// keep the middle button from starting the browser autoscroll
			pane.addListener("mousedown", function (e) {
				if (e.isMiddlePressed()) {
					e.preventDefault();
				}
			});
			// a left click on empty pane space (below the last row or in a
			// grid cell without an icon) deselects everything, and a right
			// click there opens the context menu : cellTap /
			// cellContextmenu are only fired when a cell is under the
			// pointer, so the grid background would otherwise keep the
			// previous selection alive
			pane.addListener("tap", function (e) {
				this.__onEmptyAreaTap(e, "icon");
			}, this);
			pane.addListener("contextmenu", function (e) {
				this.__onEmptyAreaContextmenu(e, "icon");
			}, this);
			this.__iconScroller.addListener("appear", this.__updateIconLayout, this);
			this.__accelerateWheelScroll(this.__iconScroller);

			// same canvas wrapper + selection chip as the list view
			this.__iconScrollerPane = new qx.ui.container.Composite();
			this.__iconScrollerPane.setLayout(new qx.ui.layout.Canvas());
			this.__iconScrollerPane.add(this.__iconScroller, {edge : 0});
			this.__iconSelectionOverlay = this.__createSelectionOverlay();
			this.__iconScrollerPane.add(this.__iconSelectionOverlay,
				{right : 20, bottom : 8});
		},

		/**
		* Cell provider : returns the widget displayed in the given cell.
		* Widgets are taken from the pool when available, otherwise a new
		* cell is created.
		* @param row {Integer} cell row
		* @param column {Integer} cell column
		* @return {qx.ui.core.Widget|null} the cell widget
		*/
		getCellWidget : function(row, column) {
			var model = this.__iconModelAt(row, column);
			if (!model) {
				return null;
			}
			var cell = this.__iconCellPool.pop();
			if (cell) {
				this.__bindIconCell(cell, model);
				return cell;
			}
			return this.__createIconCell(model);
		},

		/**
		* Cell provider : releases a cell widget back to the pool. The widget
		* is NOT destroyed here : the virtual layer removes it from its
		* children afterwards, so destroying it now would break the layer.
		* @param widget {qx.ui.core.Widget} the widget to release
		*/
		poolCellWidget : function(widget) {
			this.__iconCellPool.push(widget);
		},

		/**
		* Returns the model displayed at (row, column) or null
		* @param row {Integer} cell row
		* @param column {Integer} cell column
		* @return {Object|null} the file model
		*/
		__iconModelAt : function(row, column) {
			var files = this.__getCurrentFiles();
			var index = row * this.__iconColumns + column;
			return files[index] || null;
		},

		/**
		* Builds the widget structure of one icon cell. The individual file
		* model is bound by {@link #__bindIconCell}, so a pooled widget can
		* be reused for another file.
		* @param model {Object} the file model
		* @return {qx.ui.container.Composite} the cell widget
		*/
		__createIconCell : function(model) {
			var cell = new qx.ui.container.Composite();
			cell.setLayout(new qx.ui.layout.VBox(6));
			cell.set({padding : 6, draggable : true, cursor : "pointer"});

			var icon = new qx.ui.basic.Image();
			icon.set({width : 56, height : 56, scale : true, alignX : "center"});

			// file name centered under the icon ; rich + wrap lets long
			// names flow on up to four centered lines like GNOME files
			var label = new qx.ui.basic.Label();
			label.set({
				rich : true,
				wrap : true,
				textAlign : "center",
				alignX : "center",
				alignY : "top",
				width : this.__iconCellWidth - 12,
				height : 90
			});
			// long unbroken words wrap onto several lines instead of
			// being clipped at the label edge
			label.getContentElement().setStyle("wordBreak", "break-word");
			label.getContentElement().setStyle("overflowWrap", "break-word");

			cell.add(icon);
			cell.add(label);

			// drag & drop support (same types as the list view) : the model
			// is read from the cell at event time so pooled cells always
			// refer to the file they currently display
			cell.addListener("dragstart", function (e) {
				this.__onCellDragstart(e,
					cell.getUserData("fileBrowser2Model"));
			}, this);
			cell.addListener("dragend", this.__onDragEnd, this);
			cell.addListener("droprequest", function (e) {
				var m = cell.getUserData("fileBrowser2Model");
				e.addData("file", m.getFullName());
				e.addData("fileBrowser", this);
			}, this);

			this.__bindIconCell(cell, model);
			return cell;
		},

		/**
		* Binds a file model to an icon cell (icon, label, selection state)
		* @param cell {qx.ui.container.Composite} the cell widget
		* @param model {Object} the file model
		*/
		__bindIconCell : function(cell, model) {
			cell.setUserData("fileBrowser2Model", model);
			var children = cell.getChildren();
			children[0].setSource(this.__getModelIconImage(model));
			// escape for the rich label, truncate to about four lines
			var value = qx.bom.String.escape(
				this.__truncateLabel(model.getName(), 56));
			children[1].setValue(value);
			// size the label to its real wrapped line count so short names
			// don't leave dead space under the icon (rows are sized per
			// row by __updateIconLayout from the same measurements)
			children[1].setHeight(this.__iconLabelHeight(
				this.__iconLabelLines(model.getName())));
			// tooltip reveals the full name even when it is truncated
			children[1].setToolTipText(model.getName());

			var decorators = this.__getIconDecorators();
			cell.setDecorator(this.__iconSelection.indexOf(model) !== -1 ?
				decorators.selected : decorators.normal);
		},

		/**
		* Returns the icon resource for a file model in the icon view.
		* The icon cells display the image in a fixed 56x56 box with
		* "scale", so the custom icons are provided as 56px bitmaps
		* (with @2x retina variants) and never scaled up.
		* @param model {Object} the file model
		* @return {String} icon resource name
		*/
		__getModelIconImage : function(model) {
			if (model.getChildren) {
				return "icon/48/places/folder.png";
			}
			var image = "icon/48/mimetypes/office-document.png";
			var name = model.getName();
			switch (desk.FileSystem.getFileExtension(name).toLowerCase()) {
			// 3D mesh / geometry files (custom triangle icon)
			case "vtk":
			case "vtp":
			case "ply":
			case "obj":
			case "stl":
			case "ctm":
				image = "desk/tris-56.png";
				break;
			// medical / raster images (custom image icon)
			case "mha":
			case "mhd":
			case "nrrd":
			case "jpg":
			case "png":
			case "hdr":
			case "tif":
			case "nii":
				image = "desk/img-56.png";
				break;
			// .nii.gz is a compressed image, any other .gz is an archive
			case "gz" :
				image = name.toLowerCase().split( "." ).slice( -2 ).join( "." ) === "nii.gz" ?
					"desk/img-56.png" : "icon/48/mimetypes/archive.png";
				break;
			// archives
			case "zip":
			case "tar":
			case "tgz":
			case "bz2":
			case "xz":
			case "7z":
			case "rar":
				image = "icon/48/mimetypes/archive.png";
				break;
			// audio
			case "mp3":
			case "wav":
			case "ogg":
			case "flac":
			case "aac":
			case "m4a":
				image = "icon/48/mimetypes/media-audio.png";
				break;
			// video
			case "mp4":
			case "avi":
			case "mkv":
			case "mov":
			case "webm":
			case "flv":
				image = "icon/48/mimetypes/media-video.png";
				break;
			// plain text / source code
			case "txt":
			case "md":
			case "log":
			case "json":
			case "py":
			case "js":
			case "c":
			case "h":
			case "css":
			case "xml":
			case "yml":
			case "yaml":
			case "ini":
			case "sh":
				image = "icon/48/mimetypes/text-plain.png";
				break;
			// html
			case "html":
			case "htm":
				image = "icon/48/mimetypes/text-html.png";
				break;
			// spreadsheets
			case "csv":
			case "xls":
			case "xlsx":
			case "ods":
				image = "icon/48/mimetypes/office-spreadsheet.png";
				break;
			// presentations
			case "ppt":
			case "pptx":
				image = "icon/48/mimetypes/office-presentation.png";
				break;
			default:
				break;
			}
			return image;
		},

		/**
		* Shared decorators used to highlight the selected icon cells
		* @return {Map} {normal:, selected:}
		*/
		__getIconDecorators : function() {
			if (!this.__iconDecorators) {
				this.__iconDecorators = {
					normal : new qx.ui.decoration.Decorator().set({
						width : 2,
						style : "solid",
						color : "rgba(0,0,0,0)",
						backgroundColor : "rgba(0,0,0,0)"
					}),
					selected : new qx.ui.decoration.Decorator().set({
						width : 2,
						style : "solid",
						color : "#4a74b8",
						backgroundColor : "#d6e2f3"
					})
				};
			}
			return this.__iconDecorators;
		},

		/**
		* Truncates a label with an ellipsis character
		* @param text {String} text to truncate
		* @param max {Integer} maximum length
		* @return {String} truncated text
		*/
		__truncateLabel : function(text, max) {
			return text.length > max ?
				text.substring(0, max - 1) + "\u2026" : text;
		},

		/**
		* Returns the number of text lines a file name wraps to at the icon
		* label width (~94px), mirroring the wrap behavior of the icon labels
		* (rich, wrap, break-word). Results are cached per name.
		* @param name {String} the file name
		* @return {Integer} wrapped line count, clamped between 1 and 4
		*/
		__iconLabelLines : function(name) {
			if (!name) {
				return 1;
			}
			if (!this.__iconLabelCache) {
				this.__iconLabelCache = {};
			}
			if (this.__iconLabelCache[name] !== undefined) {
				return this.__iconLabelCache[name];
			}
			// plain hidden span with the same font / width / wrap rules as
			// the icon labels ; the used cssText mirrors the label styles
			var span = document.createElement("span");
			span.style.cssText =
				"font:12px/21.6px \"Lucida Grande\",\"DejaVu Sans\",Verdana,sans-serif;" +
				"width:94px;display:block;visibility:hidden;" +
				"position:absolute;left:-9999px;top:0;white-space:normal;" +
				"overflow-wrap:break-word;word-break:break-word;";
			span.textContent = name;
			document.body.appendChild(span);
			var lineHeight = parseFloat(
				window.getComputedStyle(span, null).lineHeight) || 21.6;
			var lines = Math.max(1, Math.round(
				span.getBoundingClientRect().height / lineHeight));
			span.parentNode.removeChild(span);
			lines = Math.min(4, lines);
			this.__iconLabelCache[name] = lines;
			return lines;
		},

		/**
		* Height of an icon label wrapping on the given number of lines
		* (line height 21.6px plus one pixel slack for font rounding)
		* @param lines {Integer} wrapped line count (1 to 4)
		* @return {Integer} label height in pixels
		*/
		__iconLabelHeight : function(lines) {
			return Math.ceil(lines * 21.6 + 1);
		},

		/**
		* Height of an icon grid row containing a name wrapped on the given
		* number of lines : 6 padding + 56 icon + 6 gap + label + 6 padding
		* @param lines {Integer} wrapped line count (1 to 4)
		* @return {Integer} row height in pixels
		*/
		__iconRowHeight : function(lines) {
			return this.__iconLabelHeight(lines) + 74;
		},

		/**
		* Returns the files shown in the icon view : children of the current
		* root directory, filtered by the filter field and the hidden files
		* flag. In icon mode the filter applies to folders as well as files.
		* @return {Array} array of file models
		*/
		__getCurrentFiles : function() {
			var children = this.__root ? this.__root.getChildren().toArray() : [];
			var filter = this.__filterField ?
				this.__filterField.getValue().toLowerCase() : "";
			var result = [];
			children.forEach(function (node) {
				if (node.getName().toLowerCase() === "loading") {
					return; // skip the temporary "Loading" placeholder
				}
				var name = node.getName().toLowerCase();
				if (!this.__displayHiddenFiles && name.indexOf(".") === 0) {
					return;
				}
				if (!filter || name.indexOf(filter) !== -1) {
					result.push(node);
				}
			}, this);
			// apply the current sort (name / size / date, ascending or
			// descending, folders always first) : both display types read
			// their data through this method, so they stay consistent
			result.sort(this.__listSortComparator.bind(this));
			return result;
		},

		/**
		* Recomputes the number of columns / rows and updates the icon grid
		*/
		__updateIconLayout : function() {
			if (!this.__iconScroller) {
				return;
			}
			var pane = this.__iconScroller.getPane();
			var size = pane.getInnerSize();
			var width = (size && size.width && size.width > 0) ?
				size.width : this.__iconCellWidth;
			var columns = Math.max(1, Math.floor(width / this.__iconCellWidth));
			var files = this.__getCurrentFiles();
			var rows = Math.max(1, Math.ceil(files.length / columns));
			this.__iconColumns = columns;

			var rowConfig = pane.getRowConfig();
			rowConfig.setItemCount(rows);
			rowConfig.resetItemSizes();
			// each row is sized from the tallest wrapped name it contains,
			// so short names leave no dead space between icon rows
			for (var i = 0; i < rows; i++) {
				var maxLines = 1;
				for (var j = 0; j < columns; j++) {
					var model = files[i * columns + j];
					if (model) {
						maxLines = Math.max(maxLines,
							this.__iconLabelLines(model.getName()));
					}
				}
				rowConfig.setItemSize(i, this.__iconRowHeight(maxLines));
			}

			var colConfig = pane.getColumnConfig();
			colConfig.setItemCount(columns);
			colConfig.resetItemSizes();
			for (var j = 0; j < columns; j++) {
				colConfig.setItemSize(j, this.__iconCellWidth);
			}

			// the pane listens to the row/column config changes and performs
			// a full update of all layers (with proper window arguments).
			// The grid appears empty until the pane is rendered (first
			// appear / resize events trigger another pass).
			pane.fullUpdate();
		},

		/**
		* Refreshes the selection highlight of the visible icon cells
		* (e.g. after a selection change)
		*/
		__iconRefreshSelection : function() {
			if (!this.__iconLayer) {
				return;
			}
			var decorators = this.__getIconDecorators();
			var children = this.__iconLayer.getChildren();
			for (var i = 0; i < children.length; i++) {
				var cell = children[i];
				if (cell.getUserData("cell.empty")) {
					continue;
				}
				var model = cell.getUserData("fileBrowser2Model");
				if (model) {
					cell.setDecorator(this.__iconSelection.indexOf(model) !== -1 ?
						decorators.selected : decorators.normal);
				}
			}
		},

		/**
		* Selects the file clicked in the icon view. Plain click selects
		* only the clicked file, ctrl+click toggles it, shift+click selects
		* the whole range between the last clicked file (the anchor) and
		* the clicked one, ctrl+shift+click merges that range into the
		* current selection (GNOME Files behavior).
		* @param e {qx.ui.virtual.core.CellEvent} cell tap event
		*/
		__onIconTap : function(e) {
			var files = this.__getCurrentFiles();
			var index = e.getRow() * this.__iconColumns + e.getColumn();
			var model = files[index];
			if (!model) {
				this.__iconSelection = [];
				this.__iconSelectionAnchor = null;
			} else if (e.isShiftPressed()) {
				// grow the selection from the anchor to the clicked cell
				var anchor = this.__iconSelectionAnchor;
				var anchorIndex = anchor ? files.indexOf(anchor) : -1;
				if (!anchor || anchorIndex < 0) {
					this.__iconSelection = [model];
					this.__iconSelectionAnchor = model;
				} else {
					var range = files.slice(
						Math.min(anchorIndex, index),
						Math.max(anchorIndex, index) + 1);
					if (e.isCtrlOrCommandPressed()) {
						// ctrl+shift : add the range to the selection
						var merged = this.__iconSelection.concat();
						range.forEach(function (m) {
							if (merged.indexOf(m) === -1) {
								merged.push(m);
							}
						}, this);
						this.__iconSelection = merged;
					} else {
						this.__iconSelection = range;
					}
					// the anchor stays put so repeated shift clicks keep
					// extending from the same reference item
				}
			} else if (e.isCtrlOrCommandPressed()) {
				var idx = this.__iconSelection.indexOf(model);
				if (idx >= 0) {
					this.__iconSelection.splice(idx, 1);
				} else {
					this.__iconSelection.push(model);
				}
				// a ctrl click re-anchors the next shift range
				this.__iconSelectionAnchor = model;
			} else {
				this.__iconSelection = [model];
				this.__iconSelectionAnchor = model;
			}
			this.__iconRefreshSelection();
			this.__updateSelectionOverlay();
			this.fireDataEvent("changeSelection",
				new qx.data.Array(this.getSelectedFiles()));
		},

		/**
		* Opens the file / enters the directory double-clicked in the icon view
		* @param e {qx.ui.virtual.core.CellEvent} cell double tap event
		*/
		__onIconDbltap : function(e) {
			var model = this.__iconModelAt(e.getRow(), e.getColumn());
			if (!model) {
				return;
			}
			if (model.getChildren) {
				this.updateRoot(model.getFullName());
			} else if (this.__fileHandler) {
				this.__fileHandler(model.getFullName());
			}
		},

		/**
		* Opens the context menu on an icon cell
		* @param e {qx.ui.virtual.core.CellEvent} cell context menu event
		*/
		__onIconContextmenu : function(e) {
			var model = this.__iconModelAt(e.getRow(), e.getColumn());
			if (model) {
				// if the right-clicked file is already part of the current
				// (possibly multi-)selection, keep the whole selection alive ;
				// otherwise collapse it to just the clicked file (GNOME Files
				// behavior)
				if (this.__iconSelection.indexOf(model) === -1) {
					this.__iconSelection = [model];
					this.__iconSelectionAnchor = model;
					this.__iconRefreshSelection();
					this.__updateSelectionOverlay();
					this.fireDataEvent("changeSelection",
						new qx.data.Array(this.getSelectedFiles()));
				}
			}
			// enable/disable "open in new window" for the clicked item even
			// when the menu is already open (no "appear" event to rely on)
			this.__updateOpenInNewWindowButton();
			this.__ensureActionsMenu();
			if (this.__contextMenu) {
				this.__contextMenu.openAtPoint({
					left : e.getDocumentLeft(),
					top : e.getDocumentTop()
				});
			}
		},


		/**
		* Deselects every file when the view is clicked on empty pane space
		* (no file under the pointer : below the grid / list or in a grid
		* cell without an icon). cellTap only fires when a cell is under
		* the pointer, so clicks on the view background would otherwise keep
		* the previous selection alive.
		* @param e {qx.event.type.Tap} the tap event
		* @param view {String} "icon" or "list"
		*/
		/**
		* Document-level context menu listener. While the context menu (opened
		* by a right click on a file or on an empty cell) is open, qooxdoo's
		* menu manager keeps it open even when the right click does not land on
		* a menu button, so qooxdoo never dispatches the click to the view
		* pane below : the pane "contextmenu" listener (see
		* {@link #__onEmptyAreaContextmenu}) is not called and the previous
		* selection is kept. A right click in the empty space below the last
		* icon row then does nothing (bug). Catching the native contextmenu in
		* the capture phase (like qooxdoo's own menu manager does for
		* pointerdown) gives every right click in the view another chance to
		* deselect, no matter which widget sits on top. The click is only
		* taken over when it belongs to this browser : the widget under the
		* pointer must be part of the browser (or of its own open context
		* menu), otherwise another window is on top and keeps its click.
		* @param e {qx.event.type.Mouse} the native context menu event
		*/
		__onDocumentContextmenu : function(e) {
			var view = this.__displayType;
			var pane = view === "list" ?
				this.__listScroller.getPane() : this.__iconScroller.getPane();
			var loc = pane.getContentLocation();
			if (!loc) {
				return; // view not laid out yet
			}
			var docX = e.getDocumentLeft();
			var docY = e.getDocumentTop();
			if (docX < loc.left || docX > loc.right ||
				docY < loc.top || docY > loc.bottom) {
				return; // outside this view : let the pane handle it
			}
			// Reject right clicks that do not belong to this browser : when
			// another window (3D viewer, terminal, ...) overlaps the view, the
			// widget under the pointer belongs to that window, and this
			// browser must not pop up its own context menu over it. The only
			// widget allowed to cover the view is this browser's own context
			// menu (see the comment at the top of this method).
			var under = document.elementFromPoint(docX, docY);
			var widget = under && qx.ui.core.Widget.getWidgetByElement(under);
			var menu = this.__contextMenu;
			if (!widget ||
				(!qx.ui.core.Widget.contains(this, widget) &&
				 !(menu && qx.ui.core.Widget.contains(menu, widget)))) {
				return; // another window is on top at the click point
			}
			// the view area never shows the native browser context menu : a
			// right click on a file is handled by the cell context menu, a
			// right click on empty space by the deselect below
			if (e.preventDefault) e.preventDefault();
			this.__onEmptyAreaContextmenu(e, view);
		},

		/**
		* Deselects every file when the view is left-clicked on empty pane
		* space. The cell tap only fires when a cell is under the pointer,
		* so a left click on the view background would otherwise keep the
		* previous selection alive.
		* @param e {qx.event.type.Tap} the tap event
		* @param view {String} "icon" or "list"
		*/
		__onEmptyAreaTap : function(e, view) {
			var pane = view === "list" ?
				this.__listScroller.getPane() : this.__iconScroller.getPane();
			var coords = pane.getCellAtPosition(
				e.getDocumentLeft(), e.getDocumentTop());
			if (coords) {
				var model = view === "list" ?
					this.__listModelAt(coords.row) :
					this.__iconModelAt(coords.row, coords.column);
				if (model) {
					return; // over a file : the cell handler selects it
				}
			}
			var selection = view === "list" ?
				this.__listSelection : this.__iconSelection;
			if (selection && selection.length) {
				this.__clearSelection(view);
			}
		},

		/**
		* Deselects every file when the view is right-clicked on empty pane
		* space and opens the context menu at the click point. The cell
		* context menu only fires when a file is under the pointer, so a
		* right click on the view background would otherwise keep the
		* previous selection and show no menu (see {@link #__onEmptyAreaTap}).
		* @param e {qx.event.type.Mouse} the context menu event
		* @param view {String} "icon" or "list"
		*/
		__onEmptyAreaContextmenu : function(e, view) {
			var pane = view === "list" ?
				this.__listScroller.getPane() : this.__iconScroller.getPane();
			var coords = pane.getCellAtPosition(
				e.getDocumentLeft(), e.getDocumentTop());
			if (coords) {
				var model = view === "list" ?
					this.__listModelAt(coords.row) :
					this.__iconModelAt(coords.row, coords.column);
				if (model) {
					return; // over a file : the cell context menu handles it
				}
			}
			var selection = view === "list" ?
				this.__listSelection : this.__iconSelection;
			if (selection && selection.length) {
				this.__clearSelection(view);
			}
			// open the context menu : its "Show hidden files" entry applies
			// to the view and the file entries below simply act on the
			// (now empty, i.e. all) selection
			this.__updateOpenInNewWindowButton();
			this.__ensureActionsMenu();
			if (this.__contextMenu) {
				this.__contextMenu.openAtPoint({
					left : e.getDocumentLeft(),
					top : e.getDocumentTop()
				});
			}
		},

		/**
		* Clears the selection of the given view and refreshes the selection
		* visuals (highlights, summary chip) and the changeSelection event
		* @param view {String} "icon" or "list"
		*/
		__clearSelection : function(view) {
			if (view === "list") {
				this.__listSelection = [];
				this.__listSelectionAnchor = null;
			} else {
				this.__iconSelection = [];
				this.__iconSelectionAnchor = null;
			}
			if (view === "list") {
				this.__listRefreshSelection();
			} else {
				this.__iconRefreshSelection();
			}
			this.__updateSelectionOverlay();
			this.fireDataEvent("changeSelection",
				new qx.data.Array(this.getSelectedFiles()));
		},

		/**
		* Fired when a drag starts on an icon cell
		* @param e {qx.event.type.Drag} drag event
		* @param model {Object} the dragged file model
		*/
		__onCellDragstart : function(e, model) {
			e.addAction("move");
			e.addType("fileBrowser");
			e.addType("file");
			var selection = this.getSelectedFiles();
			var dragged = model.getFullName();
			if (_.indexOf(selection, dragged) < 0) {
				selection = [dragged];
			}
			this.__draggedNodes = selection;
		},

		/**
		* Opens the folder under the middle mouse button ("mouse wheel
		* click") in a new FileBrowser2 window. Applies to both display
		* types. qooxdoo only synthesizes tap gestures for the primary
		* mouse button, so a middle click never reaches cellTap : this
		* handler is wired to the pane's "click" event (the Mouse handler
		* re-fires auxclick as click for the middle button, see the
		* existing "Places" sidebar rows). Plain left clicks are ignored
		* here and handled by the normal tap logic.
		* @param e {qx.event.type.Mouse} the (aux)click event
		* @param view {String} "icon" or "list" : the view the click occurred in
		*/
		__onCellMiddleClick : function(e, view) {
			if (!e.isMiddlePressed()) {
				return;
			}
			e.preventDefault();
			var pane = view === "list" ?
				this.__listScroller.getPane() : this.__iconScroller.getPane();
			var coords = pane.getCellAtPosition(
				e.getDocumentLeft(), e.getDocumentTop());
			if (!coords) {
				return;
			}
			var model = view === "list" ?
				this.__listModelAt(coords.row) :
				this.__iconModelAt(coords.row, coords.column);
			if (model && model.getChildren) {
				this.__openInNewWindow(model.getFullName());
			}
		},

		/**
		* Opens the given directory in a new standalone file browser window
		* @param dir {String} directory to open
		*/
		__openInNewWindow : function(dir) {
			new desk.FileBrowser2(dir, true).getWindow().center();
		},

		// ------------------------------------------------------------------
		// list view : a flat virtual list of the current directory, with
		// name / size / modification date columns
		// ------------------------------------------------------------------

		/**
		* Creates the list view : a column header on top of a virtual list
		* (qx.ui.virtual.core.Scroller + qx.ui.virtual.layer.WidgetCell, one
		* row per file). Each row cell is a widget built by
		* {@link #__createListCell} with three columns : name, size and
		* modification date. The layer uses a dedicated cell provider object
		* so the icon view keeps its own getCellWidget / poolCellWidget.
		*/
		__createListView : function() {
			var self = this;

			this.__listView = new qx.ui.container.Composite();
			this.__listView.setLayout(new qx.ui.layout.VBox(0));

			// column header : Name / Size / Date Modified, aligned with the
			// row columns below it (no left padding : the 22px spacer below
			// matches the row icons exactly, so the "Name" header lines up
			// with the names in the rows)
			var header = new qx.ui.container.Composite();
			header.set({
				layout : new qx.ui.layout.HBox(8),
				padding : [2, 8, 2, 0],
				backgroundColor : "#f7f6f5",
				decorator : new qx.ui.decoration.Decorator().set({
					widthBottom : 1,
					style : "solid",
					color : "#d5d4d2"
				})
			});
			// blank spacer as wide as the row file icons, so the "Name"
			// header aligns with the names in the rows
			header.add(new qx.ui.core.Spacer(22, 1));
			var nameHeader = this.__createSortableHeader("Name", "name");
			// same grow rule as the row names : without it the header name
			// stays at its content width and the Size / Date header labels
			// drift away from the row columns below them
			nameHeader.setAllowGrowX(true);
			header.add(nameHeader, {flex : 1});
			var sizeHeader = this.__createSortableHeader(
				"Size", "size", this.__listSizeColumnWidth);
			header.add(sizeHeader);
			var dateHeader = this.__createSortableHeader(
				"Date Modified", "date", this.__listDateColumnWidth);
			header.add(dateHeader);
			this.__listNameHeader = nameHeader;
			this.__listSizeHeader = sizeHeader;
			this.__listDateHeader = dateHeader;
			// mark the initial sort (name, ascending) in the header
			this.__refreshListSortHeaders();
			this.__listHeader = header;
			this.__listView.add(header);

			this.__listScroller = new qx.ui.virtual.core.Scroller(
				1, 1, this.__listRowHeight,
				this.__listSizeColumnWidth + this.__listDateColumnWidth);
			// accept drops anywhere in the list view
			this.__listScroller.setDroppable(true);
			this.__listScroller.addListener("drop", this.__onDrop, this);
			// prevent the native browser context menu on the list
			this.__listScroller.addListener("contextmenu", function (e) {
				if (e.preventDefault) e.preventDefault();
			});

			// the layer's cell provider is a dedicated object so the shared
			// getCellWidget / poolCellWidget methods of the icon view are
			// not reused for the list rows
			this.__listCellProvider = {
				getCellWidget : function(row, column) {
					return self.__getListCellWidget(row);
				},
				poolCellWidget : function(widget) {
					self.__listCellPool.push(widget);
				}
			};
			this.__listLayer = new qx.ui.virtual.layer.WidgetCell(
				this.__listCellProvider);
			this.__listScroller.getPane().addLayer(this.__listLayer);

			var pane = this.__listScroller.getPane();
			pane.addListener("cellTap", this.__onListTap, this);
			pane.addListener("cellDbltap", this.__onListDbltap, this);
			pane.addListener("cellContextmenu", this.__onListContextmenu, this);
			pane.addListener("resize", this.__updateListLayout, this);
			// middle click ("mouse wheel click") opens the folder in a new
			// window (see __onCellMiddleClick : no tap gesture is generated
			// for the middle button, so the plain "click" listener is used)
			pane.addListener("click", function (e) {
				this.__onCellMiddleClick(e, "list");
			}, this);
			// keep the middle button from starting the browser autoscroll
			pane.addListener("mousedown", function (e) {
				if (e.isMiddlePressed()) {
					e.preventDefault();
				}
			});
			// a left / right click on empty pane space (below the rows)
			// deselects everything and the right click also opens the
			// context menu : cellTap / cellContextmenu only fire when a
			// row is under the pointer
			pane.addListener("tap", function (e) {
				this.__onEmptyAreaTap(e, "list");
			}, this);
			pane.addListener("contextmenu", function (e) {
				this.__onEmptyAreaContextmenu(e, "list");
			}, this);
			this.__listScroller.addListener("appear", this.__updateListLayout, this);
			this.__accelerateWheelScroll(this.__listScroller);

			// the scroller is wrapped in a canvas so a small selection
			// summary chip can float over the bottom right corner of the
			// list. pointer-events:none lets clicks fall through to the
			// rows underneath.
			this.__listScrollerPane = new qx.ui.container.Composite();
			this.__listScrollerPane.setLayout(new qx.ui.layout.Canvas());
			this.__listScrollerPane.add(this.__listScroller, {edge : 0});
			this.__listSelectionOverlay = this.__createSelectionOverlay();
			this.__listScrollerPane.add(this.__listSelectionOverlay,
				{right : 20, bottom : 8});

			this.__listView.add(this.__listScrollerPane, {flex : 1});
		},

		/**
		* Returns the model displayed at the given list row or null
		* @param row {Integer} list row
		* @return {Object|null} the file model
		*/
		__listModelAt : function(row) {
			var files = this.__getCurrentFiles();
			return files[row] || null;
		},

		/**
		* Cell provider : returns the widget displayed in the given list row.
		* Widgets are taken from the pool when available, otherwise a new
		* cell is created.
		* @param row {Integer} list row
		* @return {qx.ui.core.Widget|null} the row widget
		*/
		__getListCellWidget : function(row) {
			var model = this.__listModelAt(row);
			if (!model) {
				return null;
			}
			var cell = this.__listCellPool.pop();
			if (cell) {
				this.__bindListCell(cell, model);
				return cell;
			}
			return this.__createListCell(model);
		},

		/**
		* Builds the widget structure of one list row : a small file icon,
		* the file name (flex, truncated with an ellipsis) and the right
		* aligned size / modification date columns.
		* @param model {Object} the file model
		* @return {qx.ui.container.Composite} the row widget
		*/
		__createListCell : function(model) {
			var cell = new qx.ui.container.Composite();
			cell.setLayout(new qx.ui.layout.HBox(8));
			cell.set({draggable : true, cursor : "pointer"});

			var icon = new qx.ui.basic.Image();
			icon.set({width : 22, height : 22, scale : true, alignY : "middle"});

			// file name, single line : clipped with an ellipsis at the edge
			// of its flex column instead of overflowing into the size column
			var name = new qx.ui.basic.Label();
			name.set({alignY : "middle"});
			// allowGrowX is false by default, which makes getSizeHint clamp
			// maxWidth to the content width, so the HBox flex could never
			// grow the name : the Size / Date columns were then misplaced
			// (their left edge varied from row to row). Letting the name
			// grow (with an unbounded max width) fixes the alignment.
			name.setAllowGrowX(true);
			name.setMaxWidth(100000);
			name.getContentElement().setStyle("overflow", "hidden");
			name.getContentElement().setStyle("textOverflow", "ellipsis");
			name.getContentElement().setStyle("whiteSpace", "nowrap");

			var size = new qx.ui.basic.Label();
			size.set({
				textAlign : "right",
				alignY : "middle",
				textColor : "#555555",
				width : this.__listSizeColumnWidth
			});

			var date = new qx.ui.basic.Label();
			date.set({
				textAlign : "right",
				alignY : "middle",
				textColor : "#555555",
				width : this.__listDateColumnWidth
			});

			cell.add(icon);
			cell.add(name, {flex : 1});
			cell.add(size);
			cell.add(date);

			// drag & drop support (same types as the icon view) : the model
			// is read from the cell at event time so pooled cells always
			// refer to the file they currently display
			cell.addListener("dragstart", function (e) {
				this.__onListCellDragstart(e,
					cell.getUserData("fileBrowser2Model"));
			}, this);
			cell.addListener("dragend", this.__onDragEnd, this);
			cell.addListener("droprequest", function (e) {
				var m = cell.getUserData("fileBrowser2Model");
				e.addData("file", m.getFullName());
				e.addData("fileBrowser", this);
			}, this);

			this.__bindListCell(cell, model);
			return cell;
		},

		/**
		* Binds a file model to a list row (icon, name, size, date and
		* selection state)
		* @param cell {qx.ui.container.Composite} the row widget
		* @param model {Object} the file model
		*/
		__bindListCell : function(cell, model) {
			cell.setUserData("fileBrowser2Model", model);
			var children = cell.getChildren();
			children[0].setSource(this.__getModelIconImage22(model));
			children[1].setValue(this.__truncateLabel(model.getName(), 80));
			children[1].setToolTipText(model.getName());
			children[2].setValue(this.__formatListSize(model));
			children[2].setToolTipText(model.getChildren ? null :
				(model.getSize ? model.getSize() : 0) + " bytes");
			children[3].setValue(this.__formatListDate(model));

			var decorators = this.__getListDecorators();
			cell.setDecorator(this.__listSelection.indexOf(model) !== -1 ?
				decorators.selected : decorators.normal);
		},

		/**
		* Returns the list row icon resource for a file model.
		* List rows display the image in a fixed 22x22 box with "scale", so
		* the custom icons are provided as 22px bitmaps (with @2x retina
		* variants) and never scaled up.
		* @param model {Object} the file model
		* @return {String} icon resource name
		*/
		__getModelIconImage22 : function(model) {
			if (model.getChildren) {
				return "icon/22/places/folder.png";
			}
			var image = "icon/22/mimetypes/office-document.png";
			var name = model.getName();
			switch (desk.FileSystem.getFileExtension(name).toLowerCase()) {
			// 3D mesh / geometry files (custom triangle icon)
			case "vtk":
			case "vtp":
			case "ply":
			case "obj":
			case "stl":
			case "ctm":
				image = "desk/tris-22.png";
				break;
			// medical / raster images (custom image icon)
			case "mha":
			case "mhd":
			case "nrrd":
			case "jpg":
			case "png":
			case "hdr":
			case "tif":
			case "nii":
				image = "desk/img-22.png";
				break;
			// .nii.gz is a compressed image, any other .gz is an archive
			case "gz" :
				image = name.toLowerCase().split( "." ).slice( -2 ).join( "." ) === "nii.gz" ?
					"desk/img-22.png" : "icon/22/mimetypes/archive.png";
				break;
			// archives
			case "zip":
			case "tar":
			case "tgz":
			case "bz2":
			case "xz":
			case "7z":
			case "rar":
				image = "icon/22/mimetypes/archive.png";
				break;
			// audio
			case "mp3":
			case "wav":
			case "ogg":
			case "flac":
			case "aac":
			case "m4a":
				image = "icon/22/mimetypes/media-audio.png";
				break;
			// video
			case "mp4":
			case "avi":
			case "mkv":
			case "mov":
			case "webm":
			case "flv":
				image = "icon/22/mimetypes/media-video.png";
				break;
			// plain text / source code
			case "txt":
			case "md":
			case "log":
			case "json":
			case "py":
			case "js":
			case "c":
			case "h":
			case "css":
			case "xml":
			case "yml":
			case "yaml":
			case "ini":
			case "sh":
				image = "icon/22/mimetypes/text-plain.png";
				break;
			// html
			case "html":
			case "htm":
				image = "icon/22/mimetypes/text-html.png";
				break;
			// spreadsheets
			case "csv":
			case "xls":
			case "xlsx":
			case "ods":
				image = "icon/22/mimetypes/office-spreadsheet.png";
				break;
			// presentations
			case "ppt":
			case "pptx":
				image = "icon/22/mimetypes/office-presentation.png";
				break;
			default:
				break;
			}
			return image;
		},

		/**
		* Formats the size of a file model for the "Size" column (folders
		* show a dash, like GNOME Files)
		* @param model {Object} the file model
		* @return {String} human readable size or a dash
		*/
		__formatListSize : function(model) {
			if (model.getChildren) {
				return "\u2014";
			}
			var size = model.getSize ? model.getSize() : 0;
			var units = [ "B", "KB", "MB", "GB", "TB" ];
			var i = 0;
			while (size >= 1024 && i < units.length - 1) {
				size /= 1024;
				i++;
			}
			return (i === 0 ? Math.round(size) : size.toFixed(1)) + " " + units[i];
		},

		/**
		* Formats the modification date of a file model for the "Date
		* Modified" column (YYYY-MM-DD HH:MM, local time). Files without a
		* modification time (broken symlinks) show a dash.
		* @param model {Object} the file model
		* @return {String} formatted date or a dash
		*/
		__formatListDate : function(model) {
			var mtime = model.getMtime ? model.getMtime() : 0;
			if (!mtime) {
				return "\u2014";
			}
			var d = new Date(mtime);
			var pad = function (n) {
				return (n < 10 ? "0" : "") + n;
			};
			return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" +
				pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
		},

		/**
		* Creates a clickable column header for the list view. Clicking it
		* sorts the current directory by that column (folders always stay
		* on top), clicking the active column again reverses the order. The
		* active column shows a small direction arrow (▲ / ▼).
		* @param label {String} header text
		* @param key {String} sort key : "name", "size" or "date"
		* @param width {Integer?null} fixed width for the right aligned
		*        Size / Date columns ; null for the flexible Name column
		* @return {qx.ui.basic.Label} the header label
		*/
		__createSortableHeader : function(label, key, width) {
			var header = new qx.ui.basic.Label(label);
			header.set({
				textColor : "#555555",
				alignY : "middle",
				cursor : "pointer"
			});
			header.setToolTipText("Sort by " + label.toLowerCase());
			if (width) {
				header.setWidth(width);
				header.setTextAlign("right");
			}
			header.addListener("click", function (e) {
				// only the primary button sorts : the middle button must
				// keep its "open in new window" behavior (qooxdoo re-fires
				// a middle auxclick as a click event)
				if (e.isLeftPressed()) {
					this.__setListSort(key);
				}
			}, this);
			return header;
		},

		/**
		* (Re)applies the list sort : sets the active column / direction,
		* updates the header arrows and re-renders both display types. The
		* sort is applied centrally in {@link #__getCurrentFiles}, so the
		* icon grid and the list always show the same order.
		* @param key {String} sort key : "name", "size" or "date"
		*/
		__setListSort : function(key) {
			if (this.__listSortKey === key) {
				// same column clicked again : toggle the direction
				this.__listSortAscending = !this.__listSortAscending;
			} else {
				this.__listSortKey = key;
				this.__listSortAscending = true;
			}
			this.__refreshListSortHeaders();
			this.__updateIconLayout();
			this.__updateListLayout();
			this.__updateSelectionOverlay();
		},

		/**
		* Puts the direction arrow (▲ ascending / ▼ descending) on the
		* active list column header and removes it from the other two.
		*/
		__refreshListSortHeaders : function() {
			var arrow = this.__listSortAscending ? "\u25B2" : "\u25BC";
			var columns = [
				[this.__listNameHeader, "name", "Name"],
				[this.__listSizeHeader, "size", "Size"],
				[this.__listDateHeader, "date", "Date Modified"]
			];
			for (var i = 0; i < columns.length; i++) {
				var header = columns[i][0];
				if (header) {
					header.setValue(columns[i][2] +
						(this.__listSortKey === columns[i][1] ?
							" " + arrow : ""));
				}
			}
		},

		/**
		* Comparator used by {@link #__getCurrentFiles} to sort the files
		* of the current directory. Folders always come first (like GNOME
		* Files), the active column (name / size / date) orders the files
		* inside each group and the direction decides ascending / descending.
		* The name is the tie-breaker, so files with the same size or
		* modification date keep a deterministic, name-ordered display.
		* @param a {Object} first file model
		* @param b {Object} second file model
		* @return {Integer} negative if a < b, positive if a > b, else zero
		*/
		__listSortComparator : function(a, b) {
			var aIsDir = !!a.getChildren;
			var bIsDir = !!b.getChildren;
			if (aIsDir !== bIsDir) {
				return aIsDir ? -1 : 1;
			}
			var r;
			if (this.__listSortKey === "size") {
				r = (a.getSize ? a.getSize() : 0) - (b.getSize ? b.getSize() : 0);
			} else if (this.__listSortKey === "date") {
				r = (a.getMtime ? a.getMtime() : 0) - (b.getMtime ? b.getMtime() : 0);
			} else {
				r = a.getName().toLowerCase()
					.localeCompare(b.getName().toLowerCase());
			}
			if (r === 0) {
				r = a.getName().toLowerCase()
					.localeCompare(b.getName().toLowerCase());
			}
			return this.__listSortAscending ? r : -r;
		},

		/**
		* Shared decorators used to highlight the selected list rows : the
		* whole row gets a flat highlight band, like GNOME Files
		* @return {Map} {normal:, selected:}
		*/
		__getListDecorators : function() {
			if (!this.__listDecorators) {
				this.__listDecorators = {
					normal : new qx.ui.decoration.Decorator().set({
						backgroundColor : "rgba(0,0,0,0)"
					}),
					selected : new qx.ui.decoration.Decorator().set({
						backgroundColor : "#d6e2f3"
					})
				};
			}
			return this.__listDecorators;
		},

		/**
		* Recomputes the number of rows (and the width of the single
		* column) and updates the virtual list
		*/
		__updateListLayout : function() {
			if (!this.__listScroller) {
				return;
			}
			var pane = this.__listScroller.getPane();
			var files = this.__getCurrentFiles();

			var rowConfig = pane.getRowConfig();
			rowConfig.setItemCount(files.length);
			rowConfig.resetItemSizes();
			for (var i = 0; i < files.length; i++) {
				rowConfig.setItemSize(i, this.__listRowHeight);
			}

			var colConfig = pane.getColumnConfig();
			colConfig.setItemCount(1);
			colConfig.resetItemSizes();
			var size = pane.getInnerSize();
			var width = (size && size.width && size.width > 0) ?
				size.width : 400;
			colConfig.setItemSize(0, width);

			// the header must span exactly the pane width so its Name /
			// Size / Date columns line up with the rows : the pupose of
			// the name flex column is to absorb the scrollbar width on
			// the right (a fixed right padding would always be off by
			// the scrollbar width whenever it is visible)
			var scroller = this.__listScroller.getBounds();
			var scrollWidth = (scroller && size && scroller.width > width) ?
				scroller.width - width : 0;
			if (this.__listHeader) {
				this.__listHeader.setPadding(2, scrollWidth, 2, 0);
			}

			pane.fullUpdate();
		},

		/**
		* Refreshes the selection highlight of the visible list rows
		* (e.g. after a selection change)
		*/
		__listRefreshSelection : function() {
			if (!this.__listLayer) {
				return;
			}
			var decorators = this.__getListDecorators();
			var children = this.__listLayer.getChildren();
			for (var i = 0; i < children.length; i++) {
				var cell = children[i];
				if (cell.getUserData("cell.empty")) {
					continue;
				}
				var model = cell.getUserData("fileBrowser2Model");
				if (model) {
					cell.setDecorator(this.__listSelection.indexOf(model) !== -1 ?
						decorators.selected : decorators.normal);
				}
			}
		},

		/**
		* Formats a byte count into a human readable size ("B" to "TB")
		* @param bytes {Number} size in bytes
		* @return {String} readable size
		*/
		__formatBytes : function(bytes) {
			var units = [ "B", "KB", "MB", "GB", "TB" ];
			var size = bytes;
			var i = 0;
			while (size >= 1024 && i < units.length - 1) {
				size /= 1024;
				i++;
			}
			return (i === 0 ? Math.round(size) : size.toFixed(1)) + " " + units[i];
		},

		/**
		* Updates the selection-summary chip floating at the bottom right
		* of the active view (list or icons) : the number of selected
		* files / folders and their total size. Only shown when at least
		* one item is selected in that view. Folder nodes carry no usable
		* content size (their size field is just the directory entry), so
		* the total only sums file sizes.
		*/
		__updateSelectionOverlay : function() {
			var isList = this.__displayType === "list";
			var overlay = isList ? this.__listSelectionOverlay :
				this.__iconSelectionOverlay;
			if (!overlay) {
				return;
			}
			var selection = isList ? this.__listSelection :
				this.__iconSelection;
			if (!selection || !selection.length) {
				overlay.exclude();
				return;
			}
			var files = 0;
			var folders = 0;
			var bytes = 0;
			for (var i = 0; i < selection.length; i++) {
				var node = selection[i];
				if (node.getChildren) {
					folders++;
				} else {
					files++;
					bytes += node.getSize ? node.getSize() : 0;
				}
			}
			var parts = [];
			if (files) {
				parts.push(files + (files === 1 ? " file" : " files"));
			}
			if (folders) {
				parts.push(folders + (folders === 1 ? " folder" : " folders"));
			}
			var text = parts.join(", ") + " selected";
			if (files > 0) {
				text += " \u00b7 " + this.__formatBytes(bytes);
			}
			overlay.setValue(text);
			overlay.show();
		},

		/**
		* Selects the file clicked in the list view. Plain click selects
		* only the clicked file, ctrl+click toggles it, shift+click selects
		* the whole range between the anchor and the clicked row,
		* ctrl+shift+click merges that range into the current selection
		* (GNOME Files behavior, same as the icon view).
		* @param e {qx.ui.virtual.core.CellEvent} cell tap event
		*/
		__onListTap : function(e) {
			var files = this.__getCurrentFiles();
			var index = e.getRow();
			var model = files[index];
			if (!model) {
				this.__listSelection = [];
				this.__listSelectionAnchor = null;
			} else if (e.isShiftPressed()) {
				// grow the selection from the anchor to the clicked row
				var anchor = this.__listSelectionAnchor;
				var anchorIndex = anchor ? files.indexOf(anchor) : -1;
				if (!anchor || anchorIndex < 0) {
					this.__listSelection = [model];
					this.__listSelectionAnchor = model;
				} else {
					var range = files.slice(
						Math.min(anchorIndex, index),
						Math.max(anchorIndex, index) + 1);
					if (e.isCtrlOrCommandPressed()) {
						// ctrl+shift : add the range to the selection
						var merged = this.__listSelection.concat();
						range.forEach(function (m) {
							if (merged.indexOf(m) === -1) {
								merged.push(m);
							}
						}, this);
						this.__listSelection = merged;
					} else {
						this.__listSelection = range;
					}
					// the anchor stays put so repeated shift clicks keep
					// extending from the same reference item
				}
			} else if (e.isCtrlOrCommandPressed()) {
				var idx = this.__listSelection.indexOf(model);
				if (idx >= 0) {
					this.__listSelection.splice(idx, 1);
				} else {
					this.__listSelection.push(model);
				}
				// a ctrl click re-anchors the next shift range
				this.__listSelectionAnchor = model;
			} else {
				this.__listSelection = [model];
				this.__listSelectionAnchor = model;
			}
			this.__listRefreshSelection();
			this.__updateSelectionOverlay();
			this.fireDataEvent("changeSelection",
				new qx.data.Array(this.getSelectedFiles()));
		},

		/**
		* Opens the file / enters the directory double-clicked in the list
		* view
		* @param e {qx.ui.virtual.core.CellEvent} cell double tap event
		*/
		__onListDbltap : function(e) {
			var model = this.__listModelAt(e.getRow());
			if (!model) {
				return;
			}
			if (model.getChildren) {
				this.updateRoot(model.getFullName());
			} else if (this.__fileHandler) {
				this.__fileHandler(model.getFullName());
			}
		},

		/**
		* Opens the context menu on a list row
		* @param e {qx.ui.virtual.core.CellEvent} cell context menu event
		*/
		__onListContextmenu : function(e) {
			var model = this.__listModelAt(e.getRow());
			if (model) {
				// if the right-clicked file is already part of the current
				// (possibly multi-)selection, keep the whole selection alive ;
				// otherwise collapse it to just the clicked file (GNOME Files
				// behavior)
				if (this.__listSelection.indexOf(model) === -1) {
					this.__listSelection = [model];
					this.__listSelectionAnchor = model;
					this.__listRefreshSelection();
					this.__updateSelectionOverlay();
					this.fireDataEvent("changeSelection",
						new qx.data.Array(this.getSelectedFiles()));
				}
			}
			// enable/disable "open in new window" for the clicked item even
			// when the menu is already open (no "appear" event to rely on)
			this.__updateOpenInNewWindowButton();
			this.__ensureActionsMenu();
			if (this.__contextMenu) {
				this.__contextMenu.openAtPoint({
					left : e.getDocumentLeft(),
					top : e.getDocumentTop()
				});
			}
		},

		/**
		* Fired when a drag starts on a list row
		* @param e {qx.event.type.Drag} drag event
		* @param model {Object} the dragged file model
		*/
		__onListCellDragstart : function(e, model) {
			e.addAction("move");
			e.addType("fileBrowser");
			e.addType("file");
			var selection = this.getSelectedFiles();
			var dragged = model.getFullName();
			if (_.indexOf(selection, dragged) < 0) {
				selection = [dragged];
			}
			this.__draggedNodes = selection;
		},

		// ------------------------------------------------------------------
		// toolbar
		// ------------------------------------------------------------------
		__toolBar : null,
		__backButton : null,
		__forwardButton : null,
		__refreshButton : null,
		// single toggle : switches between the icon and the list display
		// (its label always shows the view a click switches to)
		__viewToggle : null,
		// "Places" sidebar : collapsed/restored with the arrow in the sidebar
		// header (or a double-click on the splitter) and resized by dragging
		// the splitter. __sidebarLastWidth remembers the width to restore when
		// the sidebar is shown again ; __sidebarTab is the slim "Places" tab
		// pinned at the left edge of the window while the sidebar is hidden.
		__sidebar : null,
		__sidebarVisible : true,
		__sidebarLastWidth : 180,
		__sidebarTab : null,
		// directory history : the visited directories and the pointer to the
		// current one (the "Back" / "Forward" buttons walk this list). Each
		// entry holds {dir, iconY, listY} : the directory path plus the saved
		// vertical scroll position of the icon view (iconY) and of the list
		// view (listY), so navigating back/forward also recalls the scroll.
		__pathHistory : [],
		__pathHistoryIndex : -1,
		// GNOME-like location bar : the breadcrumb segments in a horizontal
		// scroll area, the editable path entry the bar switches to (with the
		// button that toggles it) and the current mode flag
		__crumbBox : null,
		__crumbsScroll : null,
		__crumbsRow : null,
		__pathEntry : null,
		__pathEntryButton : null,
		__editingPath : false,
		// true while the path typed in the location bar is being checked
		// against the file system (avoids double commits), before the
		// navigation actually happens
		__checkingPath : false,
		__crumbDecorators : null,

		/**
		* Creates the toolbar : a GNOME-Files-like header bar with the
		* back/forward history navigation on the left, the breadcrumb
		* location bar next to it (see {@link #__createCrumb}) and the
		* single icon/list view-switch button at the right end. The
		* location bar is flexible and shrinkable, so the header bar keeps
		* a usable width in very narrow windows.
		*/
		__createToolBar : function() {
			var toolbar = this.__toolBar = new qx.ui.toolbar.ToolBar();
			// flat header bar with a bottom border, like the GNOME Files
			// header bar (matches the "Places" sidebar styling)
			toolbar.set({
				backgroundColor : "#f2f1ef",
				decorator : new qx.ui.decoration.Decorator().set({
					widthBottom : 1,
					style : "solid",
					color : "#d5d4d2"
				})
			});

			// subtle hover highlight for the breadcrumb segments
			this.__crumbDecorators = {
				normal : new qx.ui.decoration.Decorator().set({
					width : 2,
					style : "solid",
					color : "rgba(0,0,0,0)",
					backgroundColor : "rgba(0,0,0,0)"
				}),
				hover : new qx.ui.decoration.Decorator().set({
					width : 2,
					style : "solid",
					color : "rgba(0,0,0,0)",
					backgroundColor : "#e8e6e3"
				})
			};

			// history navigation : "Back" walks to the previously visited
			// directory, "Forward" re-enters directories gone back from
			this.__backButton = new qx.ui.toolbar.Button(null, "icon/22/actions/go-previous.png");
			this.__backButton.setToolTipText("Go to the previous directory");
			this.__backButton.addListener("execute", this.goBack, this);
			toolbar.add(this.__backButton);

			this.__forwardButton = new qx.ui.toolbar.Button(null, "icon/22/actions/go-next.png");
			this.__forwardButton.setToolTipText("Go to the next directory");
			this.__forwardButton.addListener("execute", this.goForward, this);
			toolbar.add(this.__forwardButton);

			// refresh : re-read the contents of the current directory
			this.__refreshButton = new qx.ui.toolbar.Button(null, "icon/22/actions/view-refresh.png");
			this.__refreshButton.setToolTipText("Refresh the file and directory list");
			this.__refreshButton.addListener("execute", this.refresh, this);
			toolbar.add(this.__refreshButton);

			// GNOME-Files-like location bar : the current path as clickable
			// breadcrumb segments, with an editable text-field mode
			var bar = this.__crumbBox = new qx.ui.container.Composite();
			bar.setLayout(new qx.ui.layout.HBox(2));
			// flexible and shrinkable : in narrow windows the bar - and with
			// it the whole header - does not impose a minimum width
			bar.setAllowShrinkX(true);

			// a small folder icon in front of the breadcrumbs
			var folderIcon = new qx.ui.basic.Image("icon/22/places/folder.png");
			folderIcon.set({width : 22, height : 22, scale : true, alignY : "middle"});
			bar.add(folderIcon);

			// the breadcrumb segments sit in a horizontal scroll area : when
			// the window is too narrow to show the whole path, the bar
			// scrolls instead of widening the header
			var crumbsScroll = this.__crumbsScroll = new qx.ui.container.Scroll();
			crumbsScroll.set({
				height : 24,
				alignY : "middle",
				allowShrinkX : true,
				decorator : null,
				// no visible scrollbar (it would flatten the 24px strip) :
				// the bar still scrolls with the mouse wheel / trackpad
				scrollbarX : "off",
				scrollbarY : "off"
			});
			var crumbsRow = this.__crumbsRow = new qx.ui.container.Composite();
			// no gap between children : the "/"-separators sit directly on
			// the segments' padding, so the bar reads like a compact path
			crumbsRow.set({layout : new qx.ui.layout.HBox(0), height : 24, alignY : "middle"});
			crumbsScroll.add(crumbsRow);
			bar.add(crumbsScroll, {flex : 1, flexShrink : true});

			// the scrollbars are hidden (scrollbarX/Y "off"), so the scroll
			// area's factory never updates the horizontal scrollbar range
			// from the content width (it only does that for shown bars) :
			// the hidden bar keeps its default maximum (100) and long paths
			// would stop half-way. The wheel listener scrolls that bar, so
			// its maximum is kept in sync with the real overflow here
			crumbsScroll.getChildControl("pane").addListener("update", function () {
				var pane = this.__crumbsScroll.getChildControl("pane");
				var size = pane.getScrollSize();
				var inner = pane.getInnerSize();
				if (!size || !inner) {
					return;
				}
				this.__crumbsScroll.getChildControl("scrollbar-x").setMaximum(
					Math.max(0, size.width - inner.width)
				);
			}, this);

			// a mouse wheel over the breadcrumb scrolls it horizontally :
			// no scrollbar is shown, and qooxdoo's MRoll handler ignores
			// mouse-wheel roll events, so without this a long path could
			// not be wandered through (only touch / trackpad work)
			crumbsScroll.addListener("roll", function (e) {
				var delta = e.getDelta();
				// horizontal wheel / trackpad swipe scrolls directly,
				// a vertical wheel scrolls the horizontal bar
				var dx = delta.x !== 0 ? delta.x : delta.y;
				if (dx === 0) {
					return;
				}
				this.__crumbsScroll.scrollByX(dx * 3, 0);
				e.stop();
			}, this);

			// clicking the empty space right of the segments switches the
			// location bar to its editable path entry (like GNOME Files)
			crumbsScroll.addListener("click", function (e) {
				if (!e.isLeftPressed()) {
					return;
				}
				// ignore clicks that actually landed on a segment
				var w = e.getTarget();
				while (w && w !== crumbsScroll) {
					if (w.getUserData && w.getUserData("crumbDir")) {
						return;
					}
					w = w.getLayoutParent ? w.getLayoutParent() : null;
				}
				this.__enterEditMode();
			}, this);

			// the editable path entry (hidden until the location bar is
			// switched to its text-field mode)
			var pathEntry = this.__pathEntry = new qx.ui.form.TextField();
			pathEntry.set({
				placeholder : "type or paste a directory path",
				allowShrinkX : true,
				minWidth : 60,
				alignY : "middle"
			});
			pathEntry.addListener("keydown", function (e) {
				if (e.getKeyIdentifier() === "Enter") {
					this.__commitEditPath();
				} else if (e.getKeyIdentifier() === "Escape") {
					this.__exitEditMode();
				}
			}, this);
			// typing again clears the "does not exist" error marker
			pathEntry.addListener("input", function () {
				this.__pathEntry.setValid(true);
			}, this);
			// leaving the field without Enter cancels the edit
			pathEntry.addListener("blur", this.__exitEditMode, this);
			pathEntry.exclude();
			bar.add(pathEntry, {flex : 1, flexShrink : true});

			// the small "v" arrow at the right end of the location bar :
			// switches to the editable path entry (visible only while the
			// breadcrumbs are shown, like the toggle in GNOME Files)
			var pathToggle = this.__pathEntryButton = new qx.ui.basic.Label("\u25BE");
			pathToggle.set({
				cursor : "pointer",
				alignY : "middle",
				padding : [2, 7, 2, 2],
				textColor : "#555555"
			});
			pathToggle.setToolTipText("Edit the path : type a directory and press Enter");
			pathToggle.addListener("click", function (e) {
				if (e.isLeftPressed()) {
					this.__enterEditMode();
				}
			}, this);
			bar.add(pathToggle, {flexShrink : true});

			// the location bar fills the space between the navigation and
			// the view switcher (and gives it up when the window is narrow)
			toolbar.add(bar, {flex : 1, flexShrink : true});
			toolbar.set({allowShrinkX : true});

			// single view-switch button : toggles between the icon and the
			// list display, its label always showing the view a click will
			// switch to (kept in sync by __updateViewToggle)
			this.__viewToggle = new qx.ui.toolbar.Button();
			this.__viewToggle.addListener("execute", function () {
				this.__setView(this.__displayType === "list" ? "icon" : "list");
			}, this);
			toolbar.add(this.__viewToggle);
		},

		/**
		* Returns the toolbar (allows to hide it when embedding the widget)
		* @return {qx.ui.toolbar.ToolBar} the toolbar
		*/
		getToolBar : function() {
			return this.__toolBar;
		},

		/**
		* Shows or hides the "Places" sidebar (standalone layout only).
		* Collapsing sets the sidebar to 0-width and excludes it, so the
		* file list takes over the whole window and the splitter disappears ;
		* expanding restores the width the sidebar had before it was hidden.
		* While collapsed the slim "Places" tab pinned at the left edge of
		* the window is shown, giving a visible, always-available handle to
		* restore the sidebar.
		* @param visible {Boolean} true to show the sidebar
		*/
		__setSidebarVisible : function(visible) {
			if (visible === this.__sidebarVisible || !this.__sidebar) {
				return;
			}
			this.__sidebarVisible = visible;
			if (visible) {
				this.__sidebar.setWidth(this.__sidebarLastWidth);
				this.__sidebar.show();
				if (this.__sidebarTab) {
					this.__sidebarTab.exclude();
				}
			} else {
				this.__sidebarLastWidth = this.__sidebar.getWidth() ||
					this.__sidebarLastWidth;
				this.__sidebar.setWidth(0);
				this.__sidebar.exclude();
				if (this.__sidebarTab) {
					this.__sidebarTab.show();
				}
			}
		},

		/**
		* Sets the display type
		* @param type {String} "icon" or "list"
		*/
		setDisplayType : function(type) {
			this.__setView(type === "list" ? "list" : "icon");
		},

		/**
		* Returns the current display type
		* @return {String} "icon" or "list"
		*/
		getDisplayType : function() {
			return this.__displayType;
		},

		/**
		* Sets the display type and updates the layout
		* @param view {String} "icon" or "list"
		*/
		__setView : function(view) {
			this.__displayType = view === "list" ? "list" : "icon";
			if (this.__displayType === "list") {
				this.__stack.setSelection([this.__listView]);
				this.__updateListLayout();
			} else {
				this.__stack.setSelection([this.__iconScrollerPane]);
				this.__updateIconLayout();
			}
			this.__updateViewToggle();
			this.__updateSelectionOverlay();
			this.__updateNavigation();
		},

		/**
		* Updates the single view-switch button : its label shows the
		* display type a click switches to (and the tooltip describes it)
		*/
		__updateViewToggle : function() {
			if (!this.__viewToggle) {
				return;
			}
			if (this.__displayType === "list") {
				this.__viewToggle.setLabel("Icon");
				this.__viewToggle.setToolTipText("Display the files as icons");
			} else {
				this.__viewToggle.setLabel("List");
				this.__viewToggle.setToolTipText("Display the files as a list");
			}
		},

		/**
		* Updates the navigation state (back / forward buttons, the
		* breadcrumb location bar) and the "Places" sidebar highlight
		* (current directory)
		*/
		__updateNavigation : function() {
			if (this.__backButton) {
				this.__backButton.setEnabled(this.__pathHistoryIndex > 0);
			}
			if (this.__forwardButton) {
				this.__forwardButton.setEnabled(
					this.__pathHistoryIndex < this.__pathHistory.length - 1);
			}
			if (this.__crumbsRow) {
				this.__updateBreadcrumb();
			}
			// keep the editable path entry in sync with the current directory
			if (this.__pathEntry) {
				this.__pathEntry.setValue(this.__baseDir || "");
			}
			// highlight the current place in the sidebar
			if (this.__sidebarRows && this.__placeDecorators) {
				for (var dir in this.__sidebarRows) {
					this.__sidebarRows[dir].setDecorator(
						dir === this.__baseDir ?
							this.__placeDecorators.selected :
							this.__placeDecorators.normal);
				}
			}
		},

		/**
		* Splits a directory path into its components (the breadcrumb
		* segments). Leading and trailing slashes are ignored.
		* @param path {String} the directory path
		* @return {String[]} the path segments
		*/
		__pathSegments : function(path) {
			var p = (path || "").replace(/^\/+|\/+$/g, "");
			return p ? p.split("/") : [];
		},

		/**
		* Creates the separator shown between two breadcrumb segments
		* @return {qx.ui.basic.Label} the separator label
		*/
		__createCrumbSeparator : function() {
			var separator = new qx.ui.basic.Label("/");
			separator.set({
				textColor : "#888888",
				alignY : "middle",
				padding : [2, 0, 2, 0]
			});
			return separator;
		},

		/**
		* Creates one breadcrumb segment of the location bar : a clickable
		* label that navigates to the given directory (left click), opens
		* it in a new window (middle click or context menu) and shows the
		* directory path as tooltip. The current directory (the last
		* segment) is displayed bold and only opens in a new window.
		* @param name {String} the folder name shown in the segment
		* @param dir {String} the full directory the segment represents
		* @param isCurrent {Boolean} wether this segment is the current dir
		* @return {qx.ui.basic.Label} the breadcrumb label
		*/
		__createCrumb : function(name, dir, isCurrent) {
			var crumb = new qx.ui.basic.Label(name);
			crumb.set({
				cursor : "pointer",
				alignY : "middle",
				padding : [2, 5, 2, 5],
				decorator : this.__crumbDecorators.normal,
				toolTipText : dir
			});
			crumb.setUserData("crumbDir", dir);
			if (isCurrent) {
				crumb.setFont("bold");
			} else {
				crumb.addListener("mouseover", function () {
					crumb.setDecorator(this.__crumbDecorators.hover);
				}, this);
				crumb.addListener("mouseout", function () {
					crumb.setDecorator(this.__crumbDecorators.normal);
				}, this);
				crumb.addListener("click", function (e) {
					if (e.isLeftPressed()) {
						this.updateRoot(dir);
					}
				}, this);
			}
			// middle click : open the directory in a new window (qooxdoo
			// re-fires the middle auxclick as a click event)
			crumb.addListener("click", function (e) {
				if (e.isMiddlePressed()) {
					this.__openInNewWindow(dir);
				}
			}, this);
			// right click : "open in new window" entry
			var menu = new qx.ui.menu.Menu();
			var openButton = new qx.ui.menu.Button("open in new window");
			openButton.addListener("execute", function () {
				this.__openInNewWindow(dir);
			}, this);
			menu.add(openButton);
			crumb.setContextMenu(menu);
			return crumb;
		},

		/**
		* Rebuilds the breadcrumb segments of the location bar from the
		* current directory and scrolls the bar to the end, so the current
		* directory (the last segment) is visible, like in GNOME Files.
		*/
		__updateBreadcrumb : function() {
			var row = this.__crumbsRow;
			row.removeAll();
			var segments = this.__pathSegments(this.__baseDir);
			for (var i = 0; i < segments.length; i++) {
				if (i > 0) {
					row.add(this.__createCrumbSeparator());
				}
				var dir = segments.slice(0, i + 1).join("/");
				row.add(this.__createCrumb(segments[i], dir, i === segments.length - 1));
			}
			// show the last (current) segment : flush the pending layout so
			// the scroll area knows the new content width, then scroll to it
			if (qx.ui.core.queue.Manager) {
				qx.ui.core.queue.Manager.flush();
			}
			this.__crumbsScroll.scrollToX(1e9);
		},

		/**
		* Switches the location bar to its editable path entry (like the
		* text entry GNOME Files shows when the right side of the location
		* bar is clicked) : the entry is pre-filled with the current path,
		* focused and fully selected
		*/
		__enterEditMode : function() {
			if (this.__editingPath) {
				return;
			}
			this.__editingPath = true;
			this.__pathEntry.setValid(true);
			this.__crumbsScroll.exclude();
			this.__pathEntryButton.exclude();
			this.__pathEntry.show();
			this.__pathEntry.setValue(this.__baseDir || "");
			this.__pathEntry.focus();
			this.__pathEntry.selectAllText();
		},

		/**
		* Switches the location bar back to the breadcrumbs, discarding any
		* un-committed path edit
		*/
		__exitEditMode : function() {
			if (!this.__editingPath) {
				return;
			}
			this.__editingPath = false;
			this.__pathEntry.exclude();
			this.__pathEntryButton.show();
			this.__crumbsScroll.show();
		},

		/**
		* Commits the editable path entry : checks that the entered
		* directory exists, navigates to it (Enter) and switches back to
		* the breadcrumbs. A missing directory keeps the field open, marks
		* it invalid and selects the path so it can be corrected.
		*/
		__commitEditPath : function() {
			var dir = (this.__pathEntry.getValue() || "")
				.trim().replace(/^\/+|\/+$/g, "");
			if (this.__checkingPath) {
				return;
			}
			if (!dir || dir === this.__baseDir) {
				this.__exitEditMode();
				return;
			}
			// the path is asynchronously checked against the file system
			this.__checkingPath = true;
			this.__pathEntry.setValid(true);
			desk.FileSystem.exists(dir, function (err, exists) {
				this.__checkingPath = false;
				// the user may have cancelled the edit (Esc / clicked
				// away) while the check was running : then nothing happens
				if (!this.__editingPath) {
					return;
				}
				if (err || !exists) {
					this.__pathEntry.setValid(false);
					this.__pathEntry.setInvalidMessage(
						"The directory \u0022" + dir + "\u0022 does not exist");
					this.__pathEntry.focus();
					this.__pathEntry.selectAllText();
					return;
				}
				this.__exitEditMode();
				this.updateRoot(dir);
			}, this);
		},

		// ------------------------------------------------------------------
		// from desk.FileBrowser (unchanged, adapted to both display types)
		// ------------------------------------------------------------------

		/**
		* Creates the filter bar. In standalone windows it is stuck at the
		* bottom of the window, under the icon grid (and the list), so that
		* it stays visible while the view scrolls. The filter applies to
		* folders as well as files, in both display types (see
		* {@link #__getCurrentFiles}).
		*/
		__createFilter : function () {
			// create the filter bar
			var filterBox = this.__filterBox = new qx.ui.container.Composite();
			filterBox.set({
				layout : new qx.ui.layout.HBox(8),
				padding : [4, 8],
				backgroundColor : "#f7f6f5",
				decorator : new qx.ui.decoration.Decorator().set({
					widthTop : 1,
					style : "solid",
					color : "#d5d4d2"
				})
			});
			// magnifier icon + "Filter" label, like the GNOME search entry
			filterBox.add(new qx.ui.basic.Image("icon/16/actions/system-search.png"));
			var filterText = new qx.ui.basic.Label("Filter :");
			filterText.set({alignY : "middle"});
			filterBox.add(filterText);
			var filterField = new qx.ui.form.TextField();
			filterField.setValue("");
			filterField.addListener("input", this.__applyFilter, this);
			filterBox.add(filterField, {flex:1});
			this.__filterField = filterField;

			var resetButton = new qx.ui.form.Button("Reset filter");
			resetButton.setAllowGrowY(false);
			resetButton.addListener("execute",function(e){
				filterField.setValue("");
				this.__applyFilter();
			}, this);

			filterBox.add(resetButton);
		},

		/**
		* Re-applies the filter to both display types
		*/
		__applyFilter : function () {
			this.__updateIconLayout();
			this.__updateListLayout();
		},

		/**
		* Opens the currently selected file / directory (used by the
		* "Open" entry of the context menu)
		*/
		__openSelected : function () {
			var model = this.__getSelectedModel();
			if (!model) {
				return;
			}
			if (model.getChildren) {
				this.updateRoot(model.getFullName());
			} else if (this.__fileHandler) {
				this.__fileHandler(model.getFullName());
			}
		},

		/**
		* Fired whenever a file drag ends
		* @param e {qx.event.type.Drag}
		*/
		__onDragEnd : function(e) {
			this.__draggedNodes = null;
		},

		/**
		* Walks up the widget hierarchy to find the file model behind a widget
		* (either an icon cell or a list row)
		* @param widget {qx.ui.core.Widget} the widget to inspect
		* @return {Object|null} the file model, or null
		*/
		__getModelFromWidget : function(widget) {
			while (widget) {
				if (widget.getUserData) {
					var model = widget.getUserData("fileBrowser2Model");
					if (model) {
						return model;
					}
				}
				widget = widget.getLayoutParent ? widget.getLayoutParent() : null;
			}
			return null;
		},

		/**
		* Fired at each drop (both display types)
		* @param e {qx.event.type.Drop}
		*/
		__onDrop : function (e) {
			if (!e.supportsType('fileBrowser')) {
				return;
			}

			var browser = e.getData('fileBrowser');
			if (browser === this) {
				return;
			}

			var source = null;
			var dragTarget = e.getDragTarget();
			if (dragTarget) {
				var dragModel = this.__getModelFromWidget(dragTarget);
				if (dragModel) {
					source = dragModel.getFullName();
				}
			}
			if (source === null) {
				var fallback = browser.getSelectedFiles()[0];
				if (fallback) {
					source = fallback;
				}
			}
			if (source === null) {
				return;
			}

			var selection = browser.getSelectedFiles();
			var files;
			if (_.indexOf(selection, source) >= 0) {
				files = selection;
			} else {
				files = [source];
			}

			var targetModel = this.__getModelFromWidget(e.getOriginalTarget());
			var destination = targetModel ? targetModel.getFullName() : this.__baseDir;
			if (targetModel && !targetModel.getChildren) {
				destination = desk.FileSystem.getFileDirectory(destination);
			}

			// ask whether to copy or move the dropped files, then ask for
			// confirmation before executing. qxl.dialog is asynchronous, so
			// the actual copy/move happens in the dialog callbacks.
			var that = this;
			qxl.dialog.Dialog.select(
				'Copy or move the dropped file(s)?',
				[ { label : 'Copy', value : 'copy' },
				  { label : 'Move', value : 'move' } ],
				function (action) {
					if (!action) {
						return; // dialog cancelled
					}
					var count = files.length;
					qxl.dialog.Dialog.confirm(
						'Are you sure you want to ' + action + ' ' + count +
							(count === 1 ? ' file to:\n' : ' files to:\n') + destination,
						function (ok) {
							if (ok !== true) {
								return; // answered "no" or cancelled
							}
							async.each(files, function (file, callback) {
								desk.Actions.execute({
									action : action,
									source : file,
									destination : destination,
									recursive : true
									}, callback);
								}, function (err) {
									var directories = files.map(function (file) {
										return desk.FileSystem.getFileDirectory(file);
									});
									directories.push(destination);
									that.__updateDirectories(directories);
							});
						},
						that,
						'Copy or move'
					);
				},
				that,
				true,
				'Copy or move'
			);
		},

		// array to store all file browsers, usefull for updates
		__fileBrowsers : [],

		// defines whether the file browser is a standalone one
		// i.e. whether it needs to create a window
		__standAlone : false,

		// the window containing the widget when in standalone mode
		__window : null,
		__fileHandler : null,
		__baseDir : null,
		__root : null,
		__rootId : null,
		__filterField : null,
		__filterBox : null,
		__actionButton : null,
		__openInNewWindowButton : null,
		__contextMenu : null,
		__actionsMenuBuilt : false,
		// context menu buttons that need a selected file/directory :
		// disabled (and their handlers guarded) while the menu is open on
		// empty pane space and nothing is selected
		__actionButtons : null,
		__selectionRequiredActions : [
			"OOC Volume viewer",
			"download",
			"view/edit text",
			"delete",
			"rename"
		],
		__stack : null,
		__displayType : "icon",

		// "Places" sidebar state : rows by directory name, and the
		// normal / hover / selected decorators used to highlight them
		__sidebarRows : null,
		__placeDecorators : null,

		__actionNames : null,
		__actionCallbacks : null,

		/**
		* Creates the "Places" sidebar displayed on the left of the window,
		* like the GNOME Files sidebar. Each listed data directory is a row
		* that can be clicked to navigate, middle-clicked to open in a new
		* window, and right-clicked for an "open in new window" action.
		* @return {qx.ui.container.Composite}
		*/
		__getShortcutsContainer : function() {
			var settings = desk.Actions.getInstance().getSettings();
			var dataDirs = settings.dataDirs;
			var permissions = settings.permissions;
			var dirs = Object.keys(dataDirs);
			dirs.sort(this.__caseInsensitiveSort);
			var hiddenDirs = [];

			if (!this.__placeDecorators) {
				this.__placeDecorators = {
					normal : new qx.ui.decoration.Decorator().set({
						width : 2,
						style : "solid",
						color : "rgba(0,0,0,0)",
						backgroundColor : "rgba(0,0,0,0)"
					}),
					hover : new qx.ui.decoration.Decorator().set({
						width : 2,
						style : "solid",
						color : "rgba(0,0,0,0)",
						backgroundColor : "#e8e6e3"
					}),
					selected : new qx.ui.decoration.Decorator().set({
						width : 2,
						style : "solid",
						color : "#4a74b8",
						backgroundColor : "#d6e2f3"
					})
				};
			}

			var sidebar = new qx.ui.container.Composite();
			sidebar.set({
				layout : new qx.ui.layout.VBox(0),
				width : 180,
				backgroundColor : "#f2f1ef",
				decorator : new qx.ui.decoration.Decorator().set({
					widthRight : 1,
					style : "solid",
					color : "#d5d4d2"
				})
			});

			// "Places" header : the collapse arrow sticks to the left edge of
			// the pane, with the "Places" label right of it. The arrow is a
			// flat icon button (matching the toolbar's nav buttons).
			var header = new qx.ui.container.Composite();
			var headerLayout = new qx.ui.layout.HBox();
			headerLayout.setAlignY("middle");
			header.setLayout(headerLayout);
			header.set({padding : [10, 6, 6, 8]});
			var hideButton = new qx.ui.toolbar.Button(null,
				"icon/22/actions/go-previous.png");
			hideButton.set({
				marginLeft : 0,
				toolTipText : "Hide the Places sidebar"
			});
			hideButton.addListener("execute", function () {
				this.__setSidebarVisible(false);
			}, this);
			header.add(hideButton);
			var headerLabel = new qx.ui.basic.Label("Places");
			headerLabel.set({
				font : "bold",
				marginLeft : 6,
				textColor : "#555555"
			});
			header.add(headerLabel);
			sidebar.add(header);

			// scrollable list of the places
			var list = new qx.ui.container.Composite();
			list.setLayout(new qx.ui.layout.VBox(2));
			var scroll = new qx.ui.container.Scroll(list);
			sidebar.add(scroll, {flex : 1});

			dirs.forEach(function (dir) {
				var dirSettings = dataDirs[dir];
				if ((dirSettings.listed != undefined) && !dirSettings.listed)
					return;
				if ((dir === "cache") || (dir === "application") ||
					((permissions === 0) && (dir === "actions")) ||
					dirSettings.hidden) {
					hiddenDirs.push(dir);
					return;
				}
				list.add(this.__createPlaceRow(dir));
			}, this);

			// hidden places are grouped in a "More\u2026" menu at the bottom
			if (hiddenDirs.length) {
				var menu = new qx.ui.menu.Menu();
				hiddenDirs.forEach(function (dir) {
					var item = new qx.ui.menu.Button(dir);
					item.addListener("click", function (e) {
						if (e.isMiddlePressed()) {
							this.__openInNewWindow(dir);
						} else {
							this.updateRoot(dir);
						}
					}, this);
					// right-click : list an "open in new window" entry. The
					// framework displays the context menu of a menu button on
					// right-click instead of the native browser menu.
					var contextMenu = new qx.ui.menu.Menu();
					var openButton = new qx.ui.menu.Button("open in new window");
					openButton.addListener("execute", function () {
						this.__openInNewWindow(dir);
					}, this);
					contextMenu.add(openButton);
					item.setContextMenu(contextMenu);
					menu.add(item);
				}, this);
				var moreButton = new qx.ui.form.MenuButton("More\u2026", null, menu);
				moreButton.set({margin : [4, 8]});
				sidebar.add(moreButton);
			}

			return sidebar;
		},

		/**
		* Creates a row of the "Places" sidebar for the given directory :
		* a 22px icon and the directory name, with navigation (click),
		* "open in new window" (middle click / context menu) and a hover
		* highlight.
		* @param dir {String} directory the row navigates to
		* @return {qx.ui.container.Composite} the row widget
		*/
		__createPlaceRow : function(dir) {
			var row = new qx.ui.container.Composite();
			row.set({
				layout : new qx.ui.layout.HBox(8),
				decorator : this.__placeDecorators.normal,
				padding : 4,
				cursor : "pointer",
				allowGrowY : false
			});

			var icon = new qx.ui.basic.Image(
				dir === "home" ? "icon/22/places/user-home.png"
				               : "icon/22/places/folder.png");
			icon.set({width : 22, height : 22, scale : true, alignY : "middle"});
			var label = new qx.ui.basic.Label(dir);
			label.set({alignY : "middle"});
			row.add(icon);
			row.add(label);
			row.setUserData("placeDir", dir);

			row.addListener("click", function (e) {
				if (e.isMiddlePressed()) {
					this.__openInNewWindow(dir);
				} else {
					this.updateRoot(dir);
				}
			}, this);

			row.addListener("mouseover", function () {
				if (dir !== this.__baseDir) {
					row.setDecorator(this.__placeDecorators.hover);
				}
			}, this);
			row.addListener("mouseout", function () {
				row.setDecorator(dir === this.__baseDir ?
					this.__placeDecorators.selected : this.__placeDecorators.normal);
			}, this);

			var menu = new qx.ui.menu.Menu();
			var openButton = new qx.ui.menu.Button("open in new window");
			openButton.addListener("execute", function () {
				this.__openInNewWindow(dir);
			}, this);
			menu.add(openButton);
			row.setContextMenu(menu);

			if (!this.__sidebarRows) {
				this.__sidebarRows = {};
			}
			this.__sidebarRows[dir] = row;
			return row;
		},

		/** Returns the window containing the container in standalone mode
		* @return {qx.ui.window.Window} the file browser window
		*/
		getWindow : function() {
			return this.__window;
		},

		/**
		* Returns the field used to filter files
		* @return {qx.ui.form.TextField} the filter field
		*/
		getFileFilter : function() {
			return this.__filterField;
		},

		/**
		* returns the directory for the given file, session type and Id
		* @param file {String} file
		* @param sessionType {String} type of session
		* @param sessionId {Int} Id for the session
		* @return {String} session directory
		*/
		getSessionDirectory : function (file,sessionType,sessionId) {
			return file + "." + sessionType + "."+sessionId;
		},

		/**
		* Saves the current vertical scroll position (pixel offset) of both
		* display views into the history entry of the directory currently
		* displayed, so that "Back" / "Forward" (and any other navigation
		* away) can recall it. Each history entry keeps its own icon-view and
		* list-view scroll position independently, so the position is
		* restored no matter which display type is active on return.
		*/
		__saveScroll : function () {
			if (this.__pathHistoryIndex < 0) {
				return;
			}
			var entry = this.__pathHistory[this.__pathHistoryIndex];
			if (!entry) {
				return;
			}
			entry.iconY = this.__iconScroller ?
				(this.__iconScroller.getScrollY() || 0) : 0;
			entry.listY = this.__listScroller ?
				(this.__listScroller.getScrollY() || 0) : 0;
		},

		/**
		* Restores the saved vertical scroll position of the given directory
		* if it is still the directory currently displayed (guards against a
		* second navigation overtaking the previous one before its contents
		* were read). Only the active display view is scrolled, from the
		* history entry saved for that view by {@link #__saveScroll}.
		* @param targetDir {String} the directory that was just loaded
		*/
		__restoreScroll : function (targetDir) {
			if (!targetDir || !this.__baseDir || this.__baseDir !== targetDir) {
				return;
			}
			if (this.__pathHistoryIndex < 0) {
				return;
			}
			var entry = this.__pathHistory[this.__pathHistoryIndex];
			if (!entry) {
				return;
			}
			var y = this.__displayType === "list" ? entry.listY : entry.iconY;
			var scroller = this.__displayType === "list" ?
				this.__listScroller : this.__iconScroller;
			if (y && scroller) {
				scroller.scrollToY(y);
			}
		},

		/**
		* Updates/changes the root. A change of directory is recorded in
		* the navigation history (the "Back" / "Forward" buttons build on
		* it) ; calling it with the current directory simply re-reads it.
		* Each history entry stores the directory path plus the vertical
		* scroll position of the icon and list views, so going back/forward
		* recalls where the user was scrolling.
		* @param newRoot {String} new root
		*/
		updateRoot : function (newRoot) {
			var dir = newRoot || this.__baseDir;
			if (dir !== this.__baseDir) {
				// regular navigation : record the visit, dropping any
				// forward history entries (like a web browser)
				this.__saveScroll();
				this.__pathHistory = this.__pathHistory
					.slice(0, this.__pathHistoryIndex + 1);
				this.__pathHistory.push(
					{dir : dir, iconY : 0, listY : 0});
				this.__pathHistoryIndex = this.__pathHistory.length - 1;
			}
			this.__reload(dir);
		},

		/**
		* Navigates to the previous directory of the history, if any
		*/
		goBack : function () {
			if (this.__pathHistoryIndex > 0) {
				this.__saveScroll();
				this.__pathHistoryIndex--;
				this.__reload(
					this.__pathHistory[this.__pathHistoryIndex].dir);
			}
		},

		/**
		* Navigates to the next directory of the history, if any
		*/
		goForward : function () {
			if (this.__pathHistoryIndex < this.__pathHistory.length - 1) {
				this.__saveScroll();
				this.__pathHistoryIndex++;
				this.__reload(
					this.__pathHistory[this.__pathHistoryIndex].dir);
			}
		},

		/**
		* Internal : reloads the contents of the given directory (or the
		* current one) without touching the navigation history
		* @param dir {String?null} the directory to load
		*/
		__reload : function (dir) {
			this.__baseDir = dir || this.__baseDir;

			this.__root = qx.data.marshal.Json.createModel({
				name: this.__baseDir,
				fullName : this.__baseDir,
				children: []
			}, true);

			if (this.__window) {
				this.__window.setCaption(this.__baseDir);
			}
			this.__iconSelection = [];
			this.__iconSelectionAnchor = null;
			this.__listSelection = [];
			this.__listSelectionAnchor = null;

			this.__updateNavigation();

			// show an empty view while the contents are being read
			this.__updateIconLayout();
			this.__updateListLayout();
			this.__updateSelectionOverlay();

			// load the contents of the new root directory
			this.__expandDirectoryListing(this.__root);
		},

		/**
		* Re-reads the contents of the current directory (both display
		* types). Useful after files/directories changed on the server.
		*/
		refresh : function () {
			if (this.__baseDir) {
				this.updateRoot(this.__baseDir);
			}
		},

		/**
		* Handles file double-click
		* @param file {String} file to handle
		*/
		__defaultFileHandler : function (file) {
			var extension = desk.FileSystem.getFileExtension(file);
			switch (extension)
			{
			case 'js':
				if (desk.Actions.getInstance().getSettings().permissions) {
					desk.FileSystem.executeScript(file);
				} else {
					desk.Ace.TabbedEditor.open(file);
				}
				break;
			case 'html':
				window.open( desk.FileSystem.getFileURL( file ), '_blank' ).focus();				
			case 'log':
			case 'txt':
			case 'md':
			case 'yaml':
			case 'yml':
			case 'c':
			case 'cpp':
			case 'cxx':
			case 'h':
			case 'py':
			case 'css':
			case 'ini':
			case 'sh':
			case 'toml':
			case 'cfg':
			case 'conf':
			case 'env':
			case 'csv':
			case 'err':
				desk.Ace.TabbedEditor.open(file);
				break;
			case "vtk":
			case "vtp":
			case "ply":
			case "obj":
			case "stl":
			case "ctm":
			case "off":
				new desk.THREE.Viewer(file);
				break;
			case "xml":
				desk.FileSystem.readFile(file, function (error, xmlDoc) {
					xmlDoc = (new DOMParser()).parseFromString(xmlDoc, "text/xml")
					if (xmlDoc.getElementsByTagName("mesh").length !== 0) {
						new desk.THREE.Viewer(file);
					} else {
						qxl.dialog.Dialog.error('xml file of unknown type!',
							null, null, 'Error');
					}
				});
				break;
			case "gz" :
				if ( file.split( "." ).slice( -2 ).join( "." ) !== "nii.gz" ) break;
			case "png":
			case "jpg":
			case "bmp":
			case "mha":
			case "mhd":
			case "nrrd":
			case "nii":
			case "hdr":
			case "tif":
				new desk.MPR.Viewer(file);
				break;
			case "vol":
				if (desk.Actions.getInstance().getAction("vol_slice") != null) {
					new desk.MPR.Viewer(file);
				} else {
					console.log("vol_slice action does not exist. Skipping this filetype handler.")
				}
				break;
			case "json":
				desk.FileSystem.readFile(file, function (error, content) {
					try {
						var parsed = JSON.parse(content);
						if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.action !== undefined) {
							desk.Action.CREATEFROMFILE(file);
						} else {
							desk.Ace.TabbedEditor.open(file);
						}
					} catch (e) {
						desk.Ace.TabbedEditor.open(file);
					}
				});
				break;
			default:
				qxl.dialog.Dialog.warning(
					"no file handler exists for extension "+extension,
					null, null, 'No file handler');
				break;
			}
		},

		/**
		* Launches Out-of-core volume visualization
		* @param node {Object} file node
		*/
		__OOCViewAction : function (node) {
			if (!node) {
				return; // menu opened on empty pane space : nothing selected
			}
			if (!node.getChildren) {
				new desk.MPR.Viewer(node.getFullName(), {
					ooc : true,
					format : 0,
					nbOrientations : 1
					});
			} else {
				qxl.dialog.Dialog.warning("Cannot view a directory!",
					null, null, 'Cannot view a directory');
			}
		},

		/**
		* Launches the file download
		* @param node {Object} file node
		*/
		__downloadAction : function (node) {
			if (!node) {
				return; // menu opened on empty pane space : nothing selected
			}
			if (!node.getChildren) {
				desk.FileSystem.downloadFile( node.getFullName() );
            } else {
				qxl.dialog.Dialog.warning("Cannot download a directory!",
					null, null, 'Cannot download a directory');
			}
		},

		/**
		* Launches an uploader
		* @param node {Object} file node
		*/
		__uploadAction : function (node) {
			node = node || this.__root;
			var dir = node.getFullName();
			if (!node.getChildren) {
				dir = desk.FileSystem.getFileDirectory(dir);
				node = this.__getFileNode(dir);
			}
			var uploader = new desk.Uploader(dir);
			uploader.addListener("upload",
				_.throttle(function () {
					this.__expandDirectoryListing(node);
				}.bind(this), 2000)
			);
		},

		/**
		* Creates a directory
		* @param node {Object} file node
		*/
		__newDirectoryAction : function (node) {
			// menu opened on empty pane space : no node, create in the
			// directory currently displayed
			var dir = node ? node.getFullName() : this.__baseDir;
			if (node && !node.getChildren) {
				dir = desk.FileSystem.getFileDirectory(dir);
			}
			qxl.dialog.Dialog.prompt('Name of the directory to create',
				function (newDir) {
					if (!newDir) return;
					desk.Actions.execute({
						"action" : "create_directory",
						"directory" : dir + '/' + newDir},
						function () {
							this.updateDirectory(dir);
					}, this);
				}, this, 'new_dir', 'New directory');
		},

		/**
		* Deletes a file/directory
		* @param node {Object} file node
		*/
		__deleteAction : function (node) {
			var nodes = this.__getSelectedModels();
			if (!nodes.length) {
				return; // nothing selected : nothing to delete, no prompt
			}
			var message = 'Are you shure you want to delete those files/directories? \n';
			var dirs = nodes.map(function (node) {
				var file = node.getFullName();
				message +=  file + '\n';
				return desk.FileSystem.getFileDirectory(file);
			}, this);
			qxl.dialog.Dialog.confirm(message,
				function (ok) {
					if (ok !== true) return;
					async.each(nodes, function (node, callback) {
						desk.Actions.execute({
							action : node.getChildren ? 'delete_directory' : 'delete_file',
							file_name : node.getFullName(),
							directory : node.getFullName()},
							callback
						);
					}, function (err) {
						this.__updateDirectories(dirs);
					}.bind(this));
				}, this, 'Delete');
		},

		/**
		* Renames file/directory
		* @param node {Object} file node
		*/
		__renameAction : function (node) {
			if (!node) {
				return; // menu opened on empty pane space : nothing selected
			}
			var file = node.getFullName();
			qxl.dialog.Dialog.prompt('enter new file name : ',
				function (newFile) {
					// canceling the prompt calls back with no argument
					// (undefined), so guard against any falsy value : a move
					// to "dir/undefined" must never happen
					if (!newFile) {
						return;
					}
					var dir = desk.FileSystem.getFileDirectory(file);
					desk.Actions.execute({
							action : "move",
							source : file,
							destination : dir + newFile
						},
						function () {
							this.updateDirectory(dir);
					}, this);
				}, this, desk.FileSystem.getFileName(file), 'Rename');
		},

		/**
		* Creates a new file
		* @param node {Object} file node
		*/
		__newFileAction : function (node) {
			// menu opened on empty pane space : no node, create in the
			// directory currently displayed
			var dir = node ? node.getFullName() : this.__baseDir;
			if (node && !node.getChildren) {
				dir = desk.FileSystem.getFileDirectory(dir);
			}
			qxl.dialog.Dialog.prompt('enter new file name : ',
				function (baseName) {
					// same cancel guard as in __renameAction (the callback
					// gets no argument on cancel)
					if (baseName) {
						desk.FileSystem.writeFile(dir + '/' + baseName, '',
						function () {
							this.updateDirectory(dir);
						}.bind(this));
					}
				}, this, "newFile", 'New file');
		},

		/**
		* Launches the text editor on the file
		* @param node {Object} file node
		*/
		__viewEditAction : function (node) {
			if (!node) {
				return; // menu opened on empty pane space : nothing selected
			}
			if (!node.getChildren) {
				desk.Ace.TabbedEditor.open(node.getFullName());;
			}
		},

		/**
		* Copies the server-relative path(s) of the current selection to the
		* clipboard. When several files are selected each path is copied on
		* its own line.
		* @param node {Object} file node (unused, selection is used instead)
		*/
		__copyPathAction : function (node) {
			var paths = this.getSelectedFiles();
			if (!paths.length) {
				return; // menu opened on empty pane space : nothing selected
			}
			this.__copyToClipboard(paths.join('\n'));
		},

		/**
		* Copies text to the system clipboard. Uses the async clipboard API
		* (available on secure contexts such as this one) and falls back to
		* a hidden textarea + legacy execCommand where it is not present.
		* @param text {String} the text to copy
		*/
		__copyToClipboard : function (text) {
			if (navigator.clipboard && navigator.clipboard.writeText) {
				navigator.clipboard.writeText(text);
				return;
			}
			var textarea = document.createElement("textarea");
			textarea.value = text;
			textarea.setAttribute("readonly", "");
			textarea.style.position = "fixed";
			textarea.style.top = "-1000px";
			textarea.style.opacity = "0";
			document.body.appendChild(textarea);
			textarea.select();
			try {
				document.execCommand("copy");
			} catch (err) {
				// nothing more we can do : the copy simply fails
			}
			document.body.removeChild(textarea);
		},

		/**
		* Creates he default menu
		*/
		__createDefaultStaticActions : function () {
			var menu = new qx.ui.menu.Menu();
			this.__contextMenu = menu;

			var hideButton = new qx.ui.menu.CheckBox("Show hidden files");
			hideButton.setBlockToolTip(false);
			hideButton.setToolTipText("Enable this to see hidden files");
			hideButton.addListener("changeValue", function (event) {
				this.__displayHiddenFiles = event.getData();
				this.__updateIconLayout();
				this.__updateListLayout();
			}, this);
			menu.add(hideButton);

			this.__actionButtons = [];

			// the default "open" button
			var openButton = new qx.ui.menu.Button("Open");
			openButton.addListener("execute", this.__openSelected, this);
			this.__actionButtons.push({
				button : openButton,
				selectionRequired : true
			});

			menu.addSeparator();
			menu.add(openButton);

			// "open directory in a new window" : only makes sense (and is
			// only enabled) when a folder is selected
			this.__openInNewWindowButton =
				new qx.ui.menu.Button("open in new window");
			this.__openInNewWindowButton.addListener("execute", function () {
				var node = this.__getSelectedModel();
				if (node && node.getChildren) {
					this.__openInNewWindow(node.getFullName());
				}
			}, this);
			// refresh the enabled state of the selection-dependent entries
			// each time the menu is displayed
			menu.addListener("appear", function () {
				this.__updateOpenInNewWindowButton();
				this.__updateSelectionRequiredButtons();
			}, this);
			menu.add(this.__openInNewWindowButton);

			// "copy path" : copies the server-relative path(s) of the
			// current selection to the clipboard (see __copyPathAction)
			var copyPathButton = new qx.ui.menu.Button("copy path");
			copyPathButton.addListener("execute", this.__copyPathAction, this);
			this.__actionButtons.push({
				button : copyPathButton,
				selectionRequired : true
			});
			menu.add(copyPathButton);
			menu.addSeparator();

			this.__actionButton = new qx.ui.menu.Button("Actions");
			menu.add(this.__actionButton);
			menu.addSeparator();

			qx.util.DisposeUtil.disposeTriggeredBy(menu, this);

			this.__actionListener = desk.Actions.getInstance().addListener( 'update', this.__updateActions, this);
			this.__updateActions();

			if (desk.Actions.getInstance().getSettings().permissions < 1) {
				return;
			}

			this.addAction("OOC Volume viewer", this.__OOCViewAction, this);
			this.addAction("download", this.__downloadAction, this);
			this.addAction("upload", this.__uploadAction, this);
			this.addAction("view/edit text", this.__viewEditAction, this);
			this.addAction("new directory", this.__newDirectoryAction, this);
			this.addAction("delete", this.__deleteAction, this);
			this.addAction('rename', this.__renameAction, this);
			this.addAction('new file', this.__newFileAction, this);
		},

		/**
		* Enables the "open in new window" menu entry only when the current
		* selection is a folder. Called every time the context menu appears.
		*/
		__updateOpenInNewWindowButton : function () {
			if (!this.__openInNewWindowButton) {
				return;
			}
			var node = this.__getSelectedModel();
			this.__openInNewWindowButton.setEnabled(
				!!(node && node.getChildren));
		},

		/**
		* Enables/disables the context menu entries that act on a selected
		* file/directory : they do nothing useful while the menu is open on
		* empty pane space (no selection), so they are shown grayed out
		* instead of prompting with an empty selection (see the guards in
		* __renameAction / __deleteAction / ...)
		*/
		__updateSelectionRequiredButtons : function () {
			if (!this.__actionButtons) {
				return;
			}
			var empty = this.getSelectedFiles().length === 0;
			this.__actionButtons.forEach(
				function (entry) {
					if (entry.selectionRequired) {
						entry.button.setEnabled(!empty);
					}
				}
			);
		},

		/**
		* updates action list : the "actions" sub menu is rebuilt lazily
		* on the next context menu opening
		*/
		__updateActions : function () {
			this.__actionsMenuBuilt = false;
		},

		/**
		* Builds the "actions" sub menu with all available actions.
		* Called once, the first time a context menu is opened.
		*/
		__ensureActionsMenu : function () {
			if (this.__actionsMenuBuilt || !this.__actionButton) {
				return;
			}
			this.__actionsMenuBuilt = true;
			const actionMenu = new qx.ui.menu.Menu();
			this.__actionButton.setMenu( actionMenu );
			const actions = desk.Actions.getInstance().getSettings().actions;
			const libs = {};

			for ( let [ name, action ] of Object.entries(actions) ) {
				if ( !libs[ action.lib ] ) libs[ action.lib ] = [];
				libs[ action.lib ].push( name );
			}

			for ( let lib of Object.keys( libs ).sort( this.__caseInsensitiveSort ) ) {
				const menu = new qx.ui.menu.Menu();
				const menubutton = new qx.ui.menu.Button( lib, null, null, menu );
				for ( let name of libs[ lib ].sort( this.__caseInsensitiveSort ) ) {
					if ( actions[ name ].alias == name ) continue;
					const button = new qx.ui.menu.Button( name );
					const description = actions[ name ].description;
					if ( description ) {
						button.setBlockToolTip( false );
						button.setToolTipText( description );
					}
					button.addListener( "execute", this.__launch, this );
					menu.add( button );
				}
				actionMenu.add( menubutton );
			}
		},

		/**
		* fired when an action is launched via the action menu
		* @param e {qx.event.type.Event} button event
		*/
		__launch : function (e) {
			var name = e.getTarget().getLabel();
			var action = new desk.Action(name, {standalone : true});
			_.some(desk.Actions.getInstance().getSettings().actions[name].parameters, function (param) {
				if ((param.type !== "file") && (param.type !== "directory")) {
					return false;
				}
				var parameters = {};
				parameters[param.name] = this.getSelectedFiles()[0];
				action.setParameters(parameters);
				return true;
			}.bind(this));
			action.setOutputDirectory("actions/");
		},

		/**
		* Adds a new action in context menu
		* @param actionName {String} : label for the action
		* @param callback {Function} : callback for the action
		* @param context {Object} : optional context for the callback
		*/
		addAction : function (actionName, callback, context) {
			if (this.__actionNames.indexOf(actionName) == -1) {
				this.__actionNames.push(actionName);
			} else {
				console.log ('Warning : action "' + actionName + '" already exists, is overwritten!');
			}

			this.__actionCallbacks[actionName] = callback;

			var button = new qx.ui.menu.Button(actionName);
			button.setUserData("fileBrowser", this);
			button.setUserData("actionName", actionName);
			this.__actionButtons.push({
				button : button,
				selectionRequired :
					this.__selectionRequiredActions.indexOf(actionName) !== -1
			});
			button.addListener("execute", function (e) {
				var fileBrowser = button.getUserData("fileBrowser");
				var actionName = button.getUserData("actionName");
				var node = fileBrowser.__getSelectedModel();
				fileBrowser.__actionCallbacks[actionName].call(context, node);
			}, this);
			this.__contextMenu.add(button);
		},

		/**
		* Changes the callback when a double click is performed
		* @param callback {Function} callback when a file is double clicked
		*/
		setFileHandler : function (callback) {
			this.__fileHandler = callback;
		},

		/**
		* Returns the virtual scroller of the list view
		* @return {qx.ui.virtual.core.Scroller} the list view scroller
		*/
		getListView : function () {
			return this.__listScroller;
		},

		/**
		* Returns the virtual scroller of the icon view
		* @return {qx.ui.virtual.core.Scroller} the icon view scroller
		*/
		getIconView : function () {
			return this.__iconScroller;
		},

		__draggedNodes : null,

		/**
		* Returns an array of the models selected in the active display type
		* @return {Array} array of file models
		*/
		__getSelectedModels : function () {
			if (this.__displayType === "icon") {
				return this.__iconSelection.slice();
			}
			return this.__listSelection.slice();
		},

		/**
		* Returns the first selected model in the active display type
		* @return {Object|null} the selected file model or null
		*/
		__getSelectedModel : function () {
			var models = this.__getSelectedModels();
			return models.length ? models[0] : null;
		},

		/**
		* Returns an array containing currently selected files
		* @return {Array} array of files (strings)
		*/
		getSelectedFiles : function () {
			if (this.__draggedNodes) {
				return this.__draggedNodes;
			}
			return this.__getSelectedModels().map(function (node) {
				return node.getFullName();
			});
		},

		/**
		* Returns the base directory
		* @return {String} base directory
		*/
		getRootDir : function () {
			var baseDir = this.__baseDir + '/';
			if (baseDir.charAt(baseDir.length - 1) === '/') {
				baseDir = baseDir.substring(0, baseDir.length -1);
			}
			return baseDir;
		},

		/**
		* Returns node matching the file string, null if it does not exist
		* @param file {String} the file
		* @return {Object} the file node
		*/
		__getFileNode : function (file) {
			var baseDir = this.getRootDir();
			if (file.indexOf(baseDir) !== 0) {
				return null;
			}
			var inFile = file.substring(baseDir.length + 1);
			var hierarchy = inFile.length ? inFile.split('/') : [""];
			if (hierarchy[hierarchy.length - 1].length === 0) {
				hierarchy.pop();
			}
			var node = this.__root;
			for (var i = 0; i < hierarchy.length; i++) {
				if (!_.find(node.getChildren().toArray(), function (child) {
					if (child.getName() === hierarchy[i]) {
						node = child;
						return true;
					}
					return false;
				})) {
					return null;
				}
			}
			return node;
		},

		/**
		* Updates a directory
		* @param file {String} directory to update
		*/
		updateDirectory : function (file) {
			this.__fileBrowsers.forEach(function (browser) {
				var nodeId = browser.__getFileNode(file);
				if (nodeId) {
					browser.__expandDirectoryListing(nodeId);
				}
			});
		},

		/**
		* Updates directories for all matching file browsers
		* @param files {Array} array of directories/files
		*/
		__updateDirectories : function (files) {
			_.uniq(files).forEach(this.updateDirectory, this);
		},

		/**
		* sorting function to
		* @param a {String} first element to compare
		* @param b {String} second element to compare
		* @return {Boolean} returns true if a < b
		*/
		__caseInsensitiveSort : function (a, b) {
			return a.toLowerCase().localeCompare(b.toLowerCase());
		},

		/**
		* sorting function to
		* @param a {String} first element to compare
		* @param b {String} second element to compare
		* @return {Boolean} returns true if a < b
		*/
		__caseInsensitiveSort2 : function (a, b) {
			return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
		},

		/**
		* Drops files that no longer exist from the selection after the
		* current directory has been re-read (e.g. after a file was deleted
		* or moved away through the browser's own context menu). Entries
		* that still exist are remapped to the freshly created model
		* objects, so the highlights and the summary chip stay consistent.
		*/
		__pruneSelection : function() {
			var files = this.__getCurrentFiles();
			var byName = {};
			files.forEach(function (f) {
				byName[f.getFullName()] = f;
			}, this);
			var icon = this.__keepSelection(this.__iconSelection, byName);
			var list = this.__keepSelection(this.__listSelection, byName);
			var iconNames = this.__iconSelection.map(function (m) {
				return m.getFullName();
			}).join("\u0000");
			var listNames = this.__listSelection.map(function (m) {
				return m.getFullName();
			}).join("\u0000");
			this.__iconSelection = icon;
			this.__listSelection = list;
			this.__iconSelectionAnchor = this.__remapAnchor(
				this.__iconSelectionAnchor, byName, icon);
			this.__listSelectionAnchor = this.__remapAnchor(
				this.__listSelectionAnchor, byName, list);
			var newIconNames = icon.map(function (m) {
				return m.getFullName();
			}).join("\u0000");
			var newListNames = list.map(function (m) {
				return m.getFullName();
			}).join("\u0000");
			this.__iconRefreshSelection();
			this.__listRefreshSelection();
			this.__updateSelectionOverlay();
			if (newIconNames !== iconNames || newListNames !== listNames) {
				this.fireDataEvent("changeSelection",
					new qx.data.Array(this.getSelectedFiles()));
			}
		},

		/**
		* Filters a selection to the models that still exist in the current
		* files (matched by full name) and returns the fresh model objects
		* @param selection {Array} the selection to filter
		* @param byName {Map} current files indexed by full name
		* @return {Array} the kept models
		*/
		__keepSelection : function(selection, byName) {
			var out = [];
			(selection || []).forEach(function (m) {
				var cur = byName[m.getFullName()];
				if (cur && out.indexOf(cur) === -1) {
					out.push(cur);
				}
			}, this);
			return out;
		},

		/**
		* Returns the anchor model for a freshly re-read selection : the
		* old anchor is kept when it still exists, otherwise the first
		* selected file becomes the new anchor
		* @param anchor {Object|null} the previous anchor model
		* @param byName {Map} current files indexed by full name
		* @param selection {Array} the fresh selection
		* @return {Object|null} the anchor model
		*/
		__remapAnchor : function(anchor, byName, selection) {
			if (anchor && byName[anchor.getFullName()]) {
				return byName[anchor.getFullName()];
			}
			return selection.length ? selection[0] : null;
		},

		/**
		* populates directory node with contained files
		* @param node {Object} directory node to populate
		*/
		__expandDirectoryListing : function(node) {
			var directory = node.getFullName();
			var children = node.getChildren();
			desk.FileSystem.readDir(directory, function (err, files) {
				if (err) {
					console.warn("desk.FileBrowser2 : could not read directory " + directory, err);
					return;
				}
				children.removeAll();
				files.sort(this.__caseInsensitiveSort2);
				files.forEach(function (file) {
					file.fullName = directory + "/" + file.name;
					if (file.isDirectory) {
						file.children = [];
						file.loading = false;
						children.push(qx.data.marshal.Json.createModel(file));
					}
				});
				files.forEach(function (file) {
					if (!file.isDirectory) {
						file.loading = false;
						children.push(qx.data.marshal.Json.createModel(file));
					}
				});
				// update both display types : the models are read back
				// through __getCurrentFiles (filter + hidden files applied)
				this.__updateIconLayout();
				this.__updateListLayout();
				// drop deleted / moved files from the selection
				this.__pruneSelection();
				// restore the saved vertical scroll position of this
				// directory (recalled when navigating back/forward)
				this.__restoreScroll(directory);
			}, this);
		}
	}
});

