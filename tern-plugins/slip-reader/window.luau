--!strict
-- Slip reader: a memo or capture of a slip box, opened in Tern, shows as a glass quick look (look.luau): the slip as
-- Tern's own Markdown, drawn from the desk's `/api/tern` (slipbox-desk server/tern.ts). From there Enter opens the
-- desk's own reader page (`/<route>/?slip=<path>`) in a browser block beside, and the buttons float it or put it in the
-- pane's place, where every embed, footnote and answer works as on the desk. The desk's address is set once per
-- machine with "Slip reader: set desk address"; until then every slip opens as Tern opens a file. Which folders are
-- boxes comes from the desk (`/tern/boxes`).

-- Only these folders hold slips a reader shows; the rest of a box (attachments, efforts, .kinds) opens as files.
local SLIP_FOLDERS = { memos = true, captures = true, mocks = true, scraps = true, keeps = true }

type Box = { route: string, root: string }
-- `links`: what the slip links once the desk answers (`/api/tern`), each a slip by box path or a file by URL.
type Look = { route: string, path: string, links: { { slip: string?, url: string? } }? }

local boxes: { Box } = tern.kv.get("boxes") or {}
-- The slip the quick look shows; nil while it is closed.
local showing: Look? = nil

local function origin(): string?
	return tern.kv.get("origin")
end

local function encode(s: string): string
	return (s:gsub("[^%w%-%._~/]", function(c)
		return string.format("%%%02X", string.byte(c))
	end))
end

local function decode(s: string): string
	return (s:gsub("%+", " "):gsub("%%(%x%x)", function(hex)
		return string.char(tonumber(hex, 16) :: number)
	end))
end

-- Only called once an address is set: every slip `look` comes from a box the desk named.
local function reader_url(look: Look): string
	return `{origin()}/{look.route}/?slip={encode(look.path)}`
end

-- The boxes the desk serves, kept for the next start so a slip opens before the desk answers.
local function load_boxes(cx: WindowCx?)
	if not origin() then
		return
	end
	tern.fetch(`{origin()}/tern/boxes`, { timeout_ms = 5000 }, function(res, later)
		local ok, list = pcall(tern.json.decode, res.body)
		if res.status == 200 and ok and type(list) == "table" then
			boxes = list
			tern.kv.set("boxes", list)
			if cx and later then
				later:toast("success", `Slip reader: {#list} box{if #list == 1 then "" else "es"} at {origin()}`)
			end
		elseif cx and later then
			later:toast("error", `Slip reader: the desk at {origin()} didn't answer`, res.error or `HTTP {res.status}`)
		end
	end)
end

-- The box and box path of slip file `path` (absolute); nil for any other file.
local function slip_of(path: string): Look?
	if path:sub(-3) ~= ".md" then
		return nil
	end
	for _, box in boxes do
		local prefix = box.root .. "/"
		if path:sub(1, #prefix) == prefix then
			local rel = path:sub(#prefix + 1)
			local folder = rel:match("^([^/]+)/")
			return if folder and SLIP_FOLDERS[folder] then { route = box.route, path = rel } else nil
		end
	end
	return nil
end

-- The slip a link to its reader page names (`<origin>/<route>/?slip=<path>`); nil for any other link.
local function slip_at(url: string): Look?
	local at = origin()
	local base = if at then at .. "/" else nil
	if not base or url:sub(1, #base) ~= base then
		return nil
	end
	local route, path = url:sub(#base + 1):match("^([%w%._%-]+)/%?slip=([^&#]+)")
	return if route and path then { route = route, path = decode(path) } else nil
end

local function root_of(route: string): string?
	for _, box in boxes do
		if box.route == route then
			return box.root
		end
	end
	return nil
end

-- The desk's reader page for `look` in a browser block: `how` "beside" or "over" docks it by the focused pane, nil
-- floats it over that pane as a picture in picture. Handed back to Stefan once open, so no script holds it.
local function open_reader(cx: WindowCx, look: Look, how: string?)
	tern.ui.unmount("look")
	showing = nil
	local owner = cx.session:focused()
	if not owner then
		cx:open(reader_url(look))
		return
	end
	cx.browser:call({ op = "open", owner = owner, url = reader_url(look), how = how, profile = tern.json.null })
		:next(function(result, err, later)
			local failed = err or (result and result.error)
			if failed and later then
				later:toast("error", "Slip reader: no browser block", if type(failed) == "table" then failed.message else tostring(failed))
			elseif result and result.ok and later then
				later.browser:call({ op = "release", block = result.ok.block })
			end
		end)
end

local quick_look: (look: Look) -> ()

local function on_event(ev, cx: WindowCx)
	local look = showing
	if not look or ev.ev ~= "action" then
		return
	end
	if ev.value == "reader" then
		open_reader(cx, look, "beside")
	elseif ev.value == "float" then
		open_reader(cx, look, nil)
	elseif ev.value == "over" then
		open_reader(cx, look, "over")
	elseif ev.value == "file" then
		local root = root_of(look.route)
		tern.ui.unmount("look")
		showing = nil
		if root then
			cx:open(`{root}/{look.path}`, "beside")
		end
	elseif ev.value == "close" then
		tern.ui.unmount("look")
		showing = nil
	elseif ev.value:sub(1, 5) == "link:" then
		local linked = look.links and look.links[tonumber(ev.value:sub(6)) or 0]
		if linked and linked.slip then
			quick_look({ route = look.route, path = linked.slip })
		elseif linked and linked.url then
			cx:open(linked.url)
		end
	end
end

-- The quick look on `look`, over the whole window: its frame at once, the slip once the desk answers. Opening another
-- slip from it (one of its link buttons) replaces it.
function quick_look(look: Look)
	showing = look
	local name = look.path:match("([^/]+)%.md$") or look.path
	tern.ui.mount("look", {
		ui = "look",
		slot = "overlay.modal",
		model = { state = "loading", title = name, path = look.path },
		event = on_event,
		closed = function()
			showing = nil
		end,
	})
	local url = `{origin()}/{look.route}/api/tern?path={encode(look.path)}&base={encode(origin())}`
	tern.fetch(url, { timeout_ms = 8000 }, function(res)
		if showing ~= look then
			return
		end
		local ok, slip = pcall(tern.json.decode, res.body)
		if res.status ~= 200 or not ok or type(slip) ~= "table" then
			local why = res.error or (if res.status == 404 then "The desk has no such slip" else `HTTP {res.status}`)
			tern.ui.update("look", { state = "error", title = name, path = look.path, message = `{why} ({origin()})` })
			return
		end
		look.links = slip.links
		tern.ui.update("look", {
			state = "ready",
			links = slip.links,
			title = slip.title,
			emoji = slip.emoji,
			kind = slip.kind,
			settled = slip.settled,
			path = look.path,
			nativeLeaves = { body = { kind = "markdown", text = slip.markdown } },
		})
	end)
end

-- A slip file opened anywhere in Tern (a path in a chat, the Files pane, a link): the quick look. `tern open` (an
-- EDITOR) and an open in place of a file block keep Tern's own file block.
tern.route.open(function(req, _cx)
	if req.origin == "cli" or req.how == "replace" then
		return nil
	end
	local look = slip_of(req.path)
	if not look then
		return nil
	end
	quick_look(look)
	return { handled = true }
end)

-- A link to a slip's reader page (a pasted desk link, one in a chat): the quick look; with Ctrl or ⌘ held,
-- the reader beside.
tern.route.link(function(link, cx)
	local look = slip_at(link.url)
	if not look then
		return nil
	end
	if link.mods.ctrl or link.mods.cmd then
		open_reader(cx, look, "beside")
	else
		quick_look(look)
	end
	return { handled = true }
end)

tern.on("window_start", function(_cx)
	load_boxes(nil)
end)

tern.command({
	id = "address",
	title = "Slip reader: set desk address",
	run = function(cx)
		cx:prompt({ value = origin(), placeholder = "https://desk.example.ts.net", action = "save" })
			:next(function(text, _err, later)
				if text and text ~= "" and later then
					tern.kv.set("origin", (text:gsub("/+$", "")))
					load_boxes(later)
				end
			end)
	end,
})
