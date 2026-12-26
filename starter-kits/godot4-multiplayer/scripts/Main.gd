extends Node3D

const PLAYER_SCENE: PackedScene = preload("res://scenes/Player.tscn")

@onready var players_root: Node3D = $Players
@onready var lobby_panel: PanelContainer = $CanvasLayer/LobbyPanel
@onready var name_input: LineEdit = $CanvasLayer/LobbyPanel/VBox/NameInput
@onready var address_input: LineEdit = $CanvasLayer/LobbyPanel/VBox/JoinRow/AddressInput
@onready var status_label: Label = $CanvasLayer/StatusLabel
@onready var error_label: Label = $CanvasLayer/LobbyPanel/VBox/ErrorLabel


func _ready() -> void:
	NetworkManager.status_changed.connect(func(msg: String) -> void: status_label.text = msg)
	NetworkManager.connection_failed.connect(_on_error)
	multiplayer.peer_connected.connect(_on_peer_connected)
	multiplayer.peer_disconnected.connect(_on_peer_disconnected)
	_try_launcher_autoconnect()


func _try_launcher_autoconnect() -> void:
	var env_name := OS.get_environment("FRIDAY_BUILDS_PLAYER_NAME").strip_edges()
	var env_mode := OS.get_environment("FRIDAY_BUILDS_MODE").strip_edges().to_lower()
	var env_addr := OS.get_environment("FRIDAY_BUILDS_JOIN_ADDRESS").strip_edges()
	var env_port := OS.get_environment("FRIDAY_BUILDS_JOIN_PORT").to_int()
	if env_port <= 0:
		env_port = NetworkManager.DEFAULT_PORT

	for arg in OS.get_cmdline_args():
		if arg == "--host":
			env_mode = "host"
		elif arg.begins_with("--join="):
			env_mode = "join"
			var target := arg.substr(7)
			if ":" in target:
				var parts := target.split(":")
				env_addr = parts[0]
				env_port = parts[1].to_int()
			else:
				env_addr = target
		elif arg.begins_with("--port="):
			env_port = arg.substr(7).to_int()
		elif arg.begins_with("--name="):
			env_name = arg.substr(7)

	if not env_name.is_empty():
		name_input.text = env_name
	if env_mode == "host":
		_clear_players()
		if NetworkManager.host_game(name_input.text, env_port) == OK:
			_spawn_player(1)
			lobby_panel.visible = false
	elif env_mode == "join" and not env_addr.is_empty():
		address_input.text = env_addr
		_clear_players()
		if NetworkManager.join_game(env_addr, name_input.text, env_port) == OK:
			lobby_panel.visible = false


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("ui_cancel"):
		lobby_panel.visible = not lobby_panel.visible


func _on_solo_pressed() -> void:
	error_label.text = ""
	_clear_players()
	NetworkManager.start_solo(name_input.text)
	_spawn_player(1)
	lobby_panel.visible = false


func _on_host_pressed() -> void:
	error_label.text = ""
	_clear_players()
	if NetworkManager.host_game(name_input.text) == OK:
		_spawn_player(1)
		lobby_panel.visible = false


func _on_join_pressed() -> void:
	error_label.text = ""
	_clear_players()
	if NetworkManager.join_game(address_input.text, name_input.text) == OK:
		lobby_panel.visible = false


func _on_error(reason: String) -> void:
	error_label.text = reason
	lobby_panel.visible = true


func _on_peer_connected(id: int) -> void:
	if multiplayer.is_server():
		_spawn_player(id)


func _on_peer_disconnected(id: int) -> void:
	var node := players_root.get_node_or_null(str(id))
	if node != null:
		node.queue_free()


func _spawn_player(peer_id: int) -> void:
	if players_root.has_node(str(peer_id)):
		return
	var player := PLAYER_SCENE.instantiate()
	player.name = str(peer_id)
	player.position = Vector3(randf_range(-4.0, 4.0), 1.5, randf_range(-4.0, 4.0))
	players_root.add_child(player, true)


func _clear_players() -> void:
	for child in players_root.get_children():
		child.queue_free()
