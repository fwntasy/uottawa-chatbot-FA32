
import bpy
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
OUTPUT_FILE = BASE_DIR / "mascot.glb"

ANIMATIONS = {
    "idle": "idle.fbx",
    "looking": "looking.fbx",
    "handshake": "handshake.fbx",
    "talking": "talking.fbx",
    "waving": "waving.fbx"
}

# Vérification des fichiers

for filename in ANIMATIONS.values():
    if not (BASE_DIR / filename).is_file():
        raise FileNotFoundError(filename)

if not (BASE_DIR / "texture.png").is_file():
    raise FileNotFoundError("texture.png")


# Nettoyage de la scène

bpy.ops.wm.read_factory_settings(use_empty=True)


# Importation d'un fichier FBX

def import_fbx(filename):

    before = set(bpy.data.objects)

    bpy.ops.import_scene.fbx(
        filepath=str(BASE_DIR / filename),
        use_anim=True
    )

    objects = list(set(bpy.data.objects) - before)

    armatures = [
        obj for obj in objects
        if obj.type == 'ARMATURE'
    ]

    if len(armatures) != 1:
        raise RuntimeError(
            f"{filename}: nombre de squelettes inattendu"
        )

    armature = armatures[0]

    if not armature.animation_data:
        raise RuntimeError(
            f"{filename}: aucune donnée d'animation"
        )

    action = armature.animation_data.action

    if action is None:
        raise RuntimeError(
            f"{filename}: aucune animation active"
        )

    return objects, armature, action


# Signature du squelette

def skeleton_signature(armature):

    return {
        bone.name: (
            bone.parent.name if bone.parent else None
        )
        for bone in armature.data.bones
    }


# Importation du modèle principal

print("\n=== IMPORTATION DU MODELE PRINCIPAL ===")

main_objects, main_armature, idle_action = import_fbx(
    ANIMATIONS["idle"]
)

main_armature.name = "MascotRig"

main_signature = skeleton_signature(main_armature)

print("Nombre d'os :", len(main_signature))

idle_action.name = "idle"
idle_action.use_fake_user = True

actions = {
    "idle": idle_action
}


# Importation des autres animations

for name, filename in ANIMATIONS.items():

    if name == "idle":
        continue

    print(f"\n=== IMPORTATION : {name} ===")

    objects, armature, action = import_fbx(filename)

    if skeleton_signature(armature) != main_signature:
        raise RuntimeError(
            f"Squelette incompatible : {filename}"
        )

    # Vérification des matrices de repos

    for bone in armature.data.bones:

        reference = main_armature.data.bones[bone.name]

        difference = max(
            abs(
                bone.matrix_local[row][col]
                - reference.matrix_local[row][col]
            )
            for row in range(4)
            for col in range(4)
        )

        if difference > 0.001:
            raise RuntimeError(
                f"Pose de repos incompatible : "
                f"{filename}, os {bone.name}"
            )

    action.name = name
    action.use_fake_user = True

    actions[name] = action

    # Supprimer les modèles importés en double

    for obj in objects:
        bpy.data.objects.remove(
            obj,
            do_unlink=True
        )

    print(f"Animation {name} récupérée !")


# Application de la texture

print("\n=== APPLICATION DE LA TEXTURE ===")

texture = bpy.data.images.load(
    str(BASE_DIR / "texture.png"),
    check_existing=True
)

texture.pack()

material = bpy.data.materials.new(
    name="MascotMaterial"
)

material.use_nodes = True

nodes = material.node_tree.nodes
links = material.node_tree.links

principled = nodes.get("Principled BSDF")

texture_node = nodes.new("ShaderNodeTexImage")
texture_node.image = texture

links.new(
    texture_node.outputs["Color"],
    principled.inputs["Base Color"]
)

principled.inputs["Roughness"].default_value = 0.8

for obj in main_objects:

    if obj.type == 'MESH':

        obj.data.materials.clear()
        obj.data.materials.append(material)

        print("Texture appliquée :", obj.name)


# Regroupement des animations dans les pistes NLA

print("\n=== PREPARATION DES ANIMATIONS ===")

main_armature.animation_data_clear()
main_armature.animation_data_create()

for name, action in actions.items():

    track = main_armature.animation_data.nla_tracks.new()
    track.name = name

    start = int(action.frame_range[0])

    strip = track.strips.new(
        name,
        start,
        action
    )

    strip.name = name

    track.mute = True

    print(
        f"{name} : "
        f"{action.frame_range[0]} -> "
        f"{action.frame_range[1]}"
    )


# Exportation du modèle GLB

print("\n=== EXPORTATION GLB ===")

bpy.ops.export_scene.gltf(
    filepath=str(OUTPUT_FILE),
    export_format='GLB',
    export_animations=True,
    export_animation_mode='NLA_TRACKS',
    export_skins=True,
    export_materials='EXPORT'
)

print("\n================================")
print("CONVERSION TERMINEE")
print("================================")

print("Fichier :", OUTPUT_FILE)

print(
    "Taille :",
    round(OUTPUT_FILE.stat().st_size / 1024**2, 2),
    "Mo"
)

print("Animations préparées :", list(actions.keys()))