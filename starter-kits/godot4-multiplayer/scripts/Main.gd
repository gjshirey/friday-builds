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
