extends CharacterBody3D

@export var move_speed := 7.5
@export var jump_velocity := 6.5
@export var gravity := 18.0

@onready var camera: Camera3D = $Camera3D
@onready var mesh_instance: MeshInstance3D = $MeshInstance3D
@onready var name_label: Label3D = $NameLabel


func _enter_tree() -> void:
	var peer_id := name.to_int()
	if peer_id > 0:
		set_multiplayer_authority(peer_id)


func _ready() -> void:
	var my_id := name.to_int()
	var info: Dictionary = NetworkManager.players.get(my_id, { "name": "Player", "color": Color("#f5b041") })
	name_label.text = str(info.get("name", "Player"))

	var mat := StandardMaterial3D.new()
	mat.albedo_color = info.get("color", Color("#f5b041"))
	mat.roughness = 0.35
	mesh_instance.material_override = mat

	camera.current = NetworkManager.is_solo or is_multiplayer_authority()


func _physics_process(delta: float) -> void:
	if not NetworkManager.is_solo and not is_multiplayer_authority():
		return

	if not is_on_floor():
		velocity.y -= gravity * delta
	elif Input.is_action_just_pressed("jump"):
		velocity.y = jump_velocity

	var input_dir := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	var direction := Vector3(input_dir.x, 0.0, input_dir.y).normalized()
	if direction != Vector3.ZERO:
		velocity.x = direction.x * move_speed
		velocity.z = direction.z * move_speed
	else:
		velocity.x = move_toward(velocity.x, 0.0, move_speed * 6.0 * delta)
		velocity.z = move_toward(velocity.z, 0.0, move_speed * 6.0 * delta)

	move_and_slide()
