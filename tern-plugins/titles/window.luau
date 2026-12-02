-- Titles, window half: Ctrl+Shift+T (or palette › "Retitle this tab") asks the model for a new title
-- for the focused tab: its subject in a word or two, set apart from the session's other tabs. The
-- request goes to an `ask` block of the host half on the tab's host, parked out of sight; the answer
-- comes back as a `tern-titles:` link, claimed by the route below.

local SCHEME = "tern-titles:"
local ACTION = "plugin.titles.retitle"
local CHORD = "ctrl+shift+t"
-- What the model sees of a conversation: the last 12 messages, each cut to 1200 characters (its start and end).
local MAX_MESSAGES = 12
local MAX_MESSAGE = 1200
local MAX_SCREEN = 4000
-- Titles of a tab Stefan pressed past, so pressing again gives yet another one.
local KEEP_REJECTED = 5
-- The host half answers within its 20 s timeout, twice with the fallback model; past this the request is lost.
local GIVE_UP_MS = 60000

type Pending = { tab: number, expected: string?, old: string, timer: any }
local pending: { [string]: Pending } = {}
local busy: { [number]: string } = {}
local rejected: { [number]: { string } } = {}

-- Names Titles gave, by tab id (kv keys are strings): a sibling still carrying one goes to the model bare.
local function named(): { [string]: string }
	return tern.kv.get("named") or {}
end

local function trim(s: string): string
	return s:match("^%s*(.-)%s*$") :: string
end

-- Drops private-use characters (the icon glyphs programs put in pane titles).
local function clean(s: string): string
	if not utf8.len(s) then
		return trim(s)
	end
	local out = {}
	for _, c in utf8.codes(s) do
		if not ((c >= 0xE000 and c <= 0xF8FF) or c >= 0xF0000) then
			table.insert(out, utf8.char(c))
		end
	end
	return trim(table.concat(out))
end

-- The first and last `n / 2` characters of `s`, when it is longer than `n`.
local function clip(s: string, n: number): string
	local len = utf8.len(s)
	if not len then
		return if #s > n then s:sub(1, n // 2) .. "\n[…]\n" .. s:sub(-(n // 2)) else s
	end
	if len <= n then
		return s
	end
	local head = utf8.offset(s, n // 2 + 1) :: number
	local tail = utf8.offset(s, -(n // 2)) :: number
	return s:sub(1, head - 1) .. "\n[…]\n" .. s:sub(tail)
end

-- An agent's chat as the model sees it: one turn's assistant messages merged, so a busy turn can't push
-- the user's request out of view. nil when the pane runs no agent Tern can read.
local function conversation(cx, pane: number): string?
	local ok, messages = pcall(function()
		return cx.agents:transcript(pane, { last = 60 })
	end)
	if not ok or type(messages) ~= "table" then
		return nil
	end
	local merged = {}
	for _, m in messages do
		local text = trim(m.text or "")
		if text ~= "" then
			local last = merged[#merged]
			if m.role == "assistant" and last and last.role == "Assistant" then
				last.text ..= "\n" .. text
			else
				table.insert(merged, { role = if m.role == "user" then "User" else "Assistant", text = text })
			end
		end
	end
	if #merged == 0 then
		return nil
	end
	local out = {}
	for i = math.max(1, #merged - MAX_MESSAGES + 1), #merged do
		table.insert(out, merged[i].role .. ": " .. clip(merged[i].text, MAX_MESSAGE))
	end
	return table.concat(out, "\n\n")
end

-- A terminal's last lines, for a tab without an agent chat.
local function screen(cx, pane: number): string?
	local ok, text = pcall(function()
		return cx.session:read(pane, { as = "text", lines = 80 })
	end)
	if not ok or type(text) ~= "string" or not text:find("%S") then
		return nil
	end
	return if #text > MAX_SCREEN then text:sub(-MAX_SCREEN) else text
end

local function find_tab(cx, id: number)
	for _, tab in cx.session:tabs() do
		if tab.id == id then
			return tab
		end
	end
	return nil
end

-- What the tab shows: the name given to it, else its focused pane's title.
local function shown(tab): string
	return if tab.name and tab.name ~= "" then tab.name else clean(tab.title or "")
end

-- The session's other tabs as the model sees them: a name Titles gave goes in bare, anything else with a note.
local function siblings(cx, tab): { any }
	local mine = named()
	local list = tern.json.array()
	for _, other in cx.session:tabs() do
		if other.session == tab.session and other.id ~= tab.id then
			if other.name and other.name ~= "" then
				if mine[tostring(other.id)] == other.name then
					table.insert(list, other.name)
				else
					table.insert(list, { title = other.name, note = "named by hand" })
				end
			else
				local title = clean(other.title or "")
				if title ~= "" then
					table.insert(list, { title = title, note = "no name: its program's own title" })
				end
			end
		end
	end
	return list
end

local function session_name(cx, id: number): string?
	for _, s in cx.session:sessions() do
		if s.id == id then
			return s.name
		end
	end
	return nil
end

-- Clears a request; the tab's spinner goes with it.
local function settle(id: string): Pending?
	local p = pending[id]
	if not p then
		return nil
	end
	pending[id] = nil
	if busy[p.tab] == id then
		busy[p.tab] = nil
	end
	p.timer:cancel()
	tern.chrome.refresh()
	return p
end

local function retitle(cx)
	local pane = cx.session:focused()
	local tab_id = pane and cx.session:tab_of(pane)
	local tab = tab_id and find_tab(cx, tab_id)
	if not pane or not tab then
		cx:toast("error", "Couldn't retitle", "No tab has focus")
		return
	end
	-- Pressed again while the model thinks: the spinner already says so.
	if busy[tab.id] then
		return
	end
	local old = shown(tab)
	local info = cx.session:pane(pane)
	local chat = conversation(cx, pane)
	local request = {
		session = session_name(cx, tab.session),
		cwd = if info and info.cwd ~= "" then info.cwd else nil,
		siblings = siblings(cx, tab),
		conversation = chat,
		screen = if chat then nil else screen(cx, pane),
		title = old,
		rejected = tern.json.array(table.clone(rejected[tab.id] or {})),
	}
	local id = tern.sha256(`{tab.id}:{tern.now()}`):sub(1, 16)
	local block = cx:new_block("titles.ask", { tern.json.encode({ id = id, request = request }) }, "tab", { focus = false })
	if not block then
		cx:toast("error", "Couldn't retitle", "Titles isn't installed on the host this tab runs on")
		return
	end
	cx.layout:park(block)
	pending[id] = {
		tab = tab.id,
		expected = tab.name,
		old = old,
		timer = tern.timer(GIVE_UP_MS, function(later)
			if settle(id) and later then
				later:toast("error", "Couldn't retitle", "No answer from the tab's host")
			end
		end),
	}
	busy[tab.id] = id
	tern.chrome.refresh()
end

tern.command({
	id = "retitle",
	title = "Retitle this tab",
	icon = "sparkle",
	run = retitle,
})

-- Ctrl+Shift+T is Tern's New tab on a PC, and plugin keys never take a default's chord, so the bind
-- goes into the user's keybinds, once per machine: removing it there later sticks.
tern.on("window_start", function(cx)
	if tern.kv.get("bound") then
		return
	end
	if cx.settings:keybinds()[CHORD] == nil then
		cx.settings:bind(CHORD, ACTION)
	end
	tern.kv.set("bound", true)
end)

-- The tab being retitled shows a mark before its title until the answer lands.
tern.chrome.tab_title(function(tab)
	if busy[tab.id] then
		return "↻ " .. shown(tab)
	end
	return nil
end)

tern.route.link(function(link, cx)
	if link.url:sub(1, #SCHEME) ~= SCHEME then
		return nil
	end
	local ok, answer = pcall(function()
		return tern.json.decode(tern.base64.decode(link.url:sub(#SCHEME + 1)))
	end)
	-- Another window's request, or one this VM lost to a reload.
	local p = ok and type(answer) == "table" and type(answer.id) == "string" and settle(answer.id)
	if not p then
		return { handled = true }
	end
	if answer.error then
		cx:toast("error", "Couldn't retitle", answer.error)
		return { handled = true }
	end
	if type(answer.title) ~= "string" then
		cx:toast("error", "Couldn't retitle", "The model found no subject to name")
		return { handled = true }
	end
	local tab = find_tab(cx, p.tab)
	if not tab then
		return { handled = true }
	end
	-- Compare-and-set: a name typed while the model thought wins.
	if tab.name ~= p.expected then
		cx:toast("error", "Couldn't retitle", "The tab was renamed meanwhile; that name stays")
		return { handled = true }
	end
	cx.layout:name_tab(p.tab, answer.title)
	local mine = named()
	mine[tostring(p.tab)] = answer.title
	tern.kv.set("named", mine)
	local past = rejected[p.tab] or {}
	if p.old ~= "" then
		table.insert(past, p.old)
	end
	while #past > KEEP_REJECTED do
		table.remove(past, 1)
	end
	rejected[p.tab] = past
	cx:toast("success", "Renamed to " .. answer.title, if p.old ~= "" and #p.old <= 40 then "was " .. p.old else nil)
	return { handled = true }
end)

-- Names of closed tabs leave the store.
tern.on("tab_closed", function(ev, _cx)
	rejected[ev.tab] = nil
	local mine = named()
	if mine[tostring(ev.tab)] then
		mine[tostring(ev.tab)] = nil
		tern.kv.set("named", mine)
	end
end)
