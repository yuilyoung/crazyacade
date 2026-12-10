"""Attach outfit meshes to the existing animated cast in head/body local coordinates."""
import re
import bpy
import build_cast as cast

pivot = cast.pivot


def cloth(color):
    color = color.lstrip('#')
    key = "Wardrobe " + color
    return bpy.data.materials.get(key) or cast.material(key, color)


def oval(name, parent, xyz, radii, color, tilt=0):
    return cast.oval(name, parent, xyz, radii, cloth(color), tilt)


def block(name, parent, xyz, size, bevel, color):
    return cast.block(name, parent, xyz, size, bevel, cloth(color))


def tube(name, parent, points, radius, color):
    return cast.tube(name, parent, points, radius, cloth(color))


def recolor(obj, color):
    obj.data.materials[0] = cloth(color)


def find(root, name):
    return next(obj for obj in root.children_recursive if re.sub(r"\.\d+$", "", obj.name) == name)


def hide_matching(root, prefixes):
    prefixes = (prefixes,) if isinstance(prefixes, str) else tuple(prefixes)
    for obj in root.children_recursive:
        if obj.name.startswith(prefixes):
            for child in [obj, *obj.children_recursive]:
                child.hide_render = True
                child.hide_viewport = True


def dress_cast(cast_roots, skin):
    if skin == 'classic':
        return
    if skin in ('cat', 'tabby', 'tuxedo'):
        from cat_outfits import dress_cat as dress
    else:
        from standard_outfits import dress_standard as dress
    for root in cast_roots:
        bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection.children[root.users_collection[0].name]
        dress(root, skin)
        root.scale *= .95
        root.location.z += .083
