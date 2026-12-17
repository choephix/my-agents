--!strict
-- The quick look (window.luau `quick_look`): a head with the slip's emoji, title and kind, the ways on to the full
-- reader, the slip as Tern's native Markdown under it, and what it links as buttons at the foot (links inside Tern's
-- Markdown in a window mount don't open), on a modal layer (the window's modal slot places a mount but draws nothing
-- around it). Every action goes to the window entry as `action`; a link's value is `link:<n>`, 1-based.

local ACTIONS = {
	{ "reader", "Open reader" },
	{ "float", "Float" },
	{ "over", "In place" },
	{ "file", "Source" },
	{ "close", "×" },
}

-- How many link buttons the foot holds now, to take away those a new slip doesn't have.
local shown = 0

local function update(ui, model)
	local links = model.links or {}
	for i = #links + 1, shown do
		ui.remove(`link{i}`)
	end
	for i, linked in links do
		local key = `link{i}`
		if i > shown then
			ui.el(key, "links", "button")
			ui.classes(key, if linked.slip then "sr-link" else "sr-link sr-file")
			ui.bind(key, "click")
		end
		ui.text(key, if linked.emoji and linked.emoji ~= "" then `{linked.emoji} {linked.title}` else linked.title)
	end
	shown = #links
	ui.classes("links", if #links > 0 then "sr-links" else "sr-links sr-none")
	ui.text("emoji", model.emoji or "")
	ui.text("title", model.title or "")
	ui.text("meta", if model.settled and model.settled ~= "" then `{model.kind} · settled` else model.kind or "")
	ui.classes("look", `sr-look {model.state}`)
	if model.state == "ready" then
		ui.text("note", "")
		ui.embed("body", "native", "body")
	else
		ui.text("note", if model.state == "error" then model.message or "" else "Loading…")
	end
end

return {
	mount = function(ui, model)
		ui.el("look", "", "div")
		ui.el("head", "look", "div")
		ui.classes("head", "sr-head")
		ui.el("emoji", "head", "span")
		ui.classes("emoji", "sr-emoji")
		ui.el("title", "head", "h2")
		ui.classes("title", "sr-title")
		ui.el("meta", "head", "span")
		ui.classes("meta", "sr-meta")
		ui.el("actions", "head", "div")
		ui.classes("actions", "sr-actions")
		for _, action in ACTIONS do
			local key, label = action[1], action[2]
			ui.el(key, "actions", "button")
			ui.classes(key, if key == "reader" then "sr-act sr-primary" else "sr-act")
			ui.text(key, label)
			ui.bind(key, "click")
		end
		ui.el("note", "look", "p")
		ui.classes("note", "sr-note")
		ui.el("body", "look", "div")
		ui.classes("body", "sr-body")
		ui.el("links", "look", "div")
		ui.shortcut("look", "enter", "reader", { label = "Open in the desk's reader" })
		ui.layer("look", "modal", { trap = "modal", focus = "reader" })
		update(ui, model)
	end,
	update = update,
	event = function(ui, ev)
		if ev.ev == "click" then
			ui.send(ev.key, "action", if ev.key:sub(1, 4) == "link" then `link:{ev.key:sub(5)}` else ev.key)
		elseif ev.ev == "shortcut" then
			ui.send("look", "action", ev.value)
		end
	end,
}
