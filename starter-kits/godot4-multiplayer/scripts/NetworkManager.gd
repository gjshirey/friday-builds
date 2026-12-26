extends Node

signal lobby_updated(players: Dictionary)
signal status_changed(message: String)
signal connection_failed(reason: String)

const DEFAULT_PORT := 7777
const MAX_PLAYERS := 8

var players: Dictionary = {} # peer_id -> { "name": String, "color": Color }
var local_player_name := "Player"
var external_ip := ""
var is_solo := false

var _upnp: UPNP = null
var _mapped_port := 0

const PALETTE: Array[Color] = [
	Color("#f5b041"),
	Color("#67e8f9"),
	Color("#79dfaf"),
	Color("#f472b6"),
	Color("#a78bfa"),
	Color("#fb923c"),
]


func _ready() -> void:
	multiplayer.peer_connected.connect(_on_peer_connected)
	multiplayer.peer_disconnected.connect(_on_peer_disconnected)
	multiplayer.connected_to_server.connect(_on_connected_to_server)
	multiplayer.connection_failed.connect(_on_connection_failed)
	multiplayer.server_disconnected.connect(_on_server_disconnected)


func start_solo(player_name: String) -> void:
	disconnect_all()
	is_solo = true
	local_player_name = player_name.strip_edges() if not player_name.strip_edges().is_empty() else "Player"
	players = { 1: { "name": local_player_name, "color": PALETTE[0] } }
	status_changed.emit("Solo Mode")
	lobby_updated.emit(players)


func host_game(player_name: String, port: int = DEFAULT_PORT, use_upnp: bool = true) -> Error:
	disconnect_all()
	is_solo = false
	local_player_name = player_name.strip_edges() if not player_name.strip_edges().is_empty() else "Host"

	var peer := ENetMultiplayerPeer.new()
	var err := peer.create_server(port, MAX_PLAYERS)
	if err != OK:
		connection_failed.emit("Could not start server on port %d (code %d)." % [port, err])
		return err

	multiplayer.multiplayer_peer = peer
	players = { 1: { "name": local_player_name, "color": PALETTE[0] } }
	status_changed.emit("Hosting on UDP :%d" % port)
	lobby_updated.emit(players)

	if use_upnp:
		_try_upnp_forward(port)
	return OK


func join_game(address: String, player_name: String, port: int = DEFAULT_PORT) -> Error:
	disconnect_all()
	is_solo = false
	var target := address.strip_edges()
	if target.is_empty():
		target = "127.0.0.1"
	local_player_name = player_name.strip_edges() if not player_name.strip_edges().is_empty() else "Player"

	var peer := ENetMultiplayerPeer.new()
	var err := peer.create_client(target, port)
	if err != OK:
		connection_failed.emit("Could not connect to %s:%d (code %d)." % [target, port, err])
		return err

	multiplayer.multiplayer_peer = peer
	status_changed.emit("Connecting to %s:%d..." % [target, port])
	return OK


func disconnect_all() -> void:
	if _upnp != null and _mapped_port > 0:
		_upnp.delete_port_mapping(_mapped_port, "UDP")
		_mapped_port = 0
		_upnp = null
	external_ip = ""
	if multiplayer.multiplayer_peer != null:
		multiplayer.multiplayer_peer.close()
		multiplayer.multiplayer_peer = null
	players.clear()
	is_solo = false


func _try_upnp_forward(port: int) -> void:
	var upnp := UPNP.new()
	var discover_result := upnp.discover(2000, 2, "InternetGatewayDevice")
	if discover_result != UPNP.UPNP_RESULT_SUCCESS:
		status_changed.emit("Hosting on :%d (LAN / Tailscale IP)" % port)
		return
	var gateway := upnp.get_gateway()
	if gateway != null and gateway.is_valid_gateway():
		if upnp.add_port_mapping(port, port, "FridayBuilds", "UDP") == UPNP.UPNP_RESULT_SUCCESS:
			_upnp = upnp
			_mapped_port = port
			external_ip = upnp.query_external_address()
			status_changed.emit("Hosting online: %s:%d" % [external_ip, port])
			return
	status_changed.emit("Hosting on :%d (LAN / Tailscale IP)" % port)


func _on_peer_connected(id: int) -> void:
	if multiplayer.is_server():
		_register_player.rpc_id(id, local_player_name)


func _on_peer_disconnected(id: int) -> void:
	players.erase(id)
	lobby_updated.emit(players)


func _on_connected_to_server() -> void:
	var my_id := multiplayer.get_unique_id()
	_register_player.rpc(local_player_name)
	status_changed.emit("Connected (Peer #%d)" % my_id)


func _on_connection_failed() -> void:
	disconnect_all()
	connection_failed.emit("Connection timed out. Check host IP/port or Tailscale.")


func _on_server_disconnected() -> void:
	disconnect_all()
	connection_failed.emit("Host closed the session.")


@rpc("any_peer", "reliable")
func _register_player(player_name: String) -> void:
	var sender_id := multiplayer.get_remote_sender_id()
	var color := PALETTE[players.size() % PALETTE.size()]
	players[sender_id] = { "name": player_name, "color": color }
	if multiplayer.is_server():
		_sync_roster.rpc(players)
	lobby_updated.emit(players)


@rpc("authority", "call_local", "reliable")
func _sync_roster(roster: Dictionary) -> void:
	players = roster
	lobby_updated.emit(players)
