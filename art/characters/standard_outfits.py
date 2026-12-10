"""Five original fitted outfits for the four sculpted mascots."""
from math import cos, radians, sin, tau
from outfit_tools import block, cloth, find, hide_matching, oval, pivot, recolor, tube


SWATCHES = {
    'sunset': ('ec8876', 'a94f67', 'ffe5b0'),
    'mint': ('83c8a0', '3b806e', 'fbefbc'),
    'astronaut': ('ecf5ef', '567591', 'ff9d68'),
    'bee': ('f9cf65', '514249', 'dcf6ea'),
    'raincoat': ('f5c950', '388298', 'ffeb9f'),
}
UNIFORM_ACCESSORIES = ('Sailor collar','Sailor piping','Kerchief','Long scarf','Short scarf','Dorsal fin',
    'Apron','Baker apron','Pouch','Daisy clasp','Field basket','Basket hoop','Lily leaf','Flared berry',
    'Jam pocket','Pocket hem','Mail strap','Swinging satchel','Postal knapsack','Flap','Post cap')


def dress_standard(root, skin):
    main, dark, light = SWATCHES[skin]
    hide_matching(root, UNIFORM_ACCESSORIES)
    chest, head = find(root, 'Chest'), find(root, 'Head')
    for obj in root.children_recursive:
        if obj.name.startswith(('Stuffed body', 'Puffed sleeve')):
            recolor(obj, main)
        if obj.name.startswith('Round-toed shoe'):
            recolor(obj, dark)
    if skin == 'sunset':
        hat = pivot('Straw boater', head, (-.12, .015, 1.07))
        hat.rotation_euler.y = radians(-9)
        oval('Wide straw brim', hat, (0, 0, 0), (.92, .68, .107), 'ffd36c')
        oval('Boater crown', hat, (0, .01, .13), (.54, .445, .23), main)
        oval('Woven hatband', hat, (0, 0, .079), (.535, .443, .09), dark)
        oval('Peach poncho', chest, (0, 0, .59), (.73, .495, .405), main)
        for sign in (-1, 1):
            tube('Cream chevron', chest, [(sign*.59,-.286,.63),(sign*.34,-.442,.514),(0,-.5,.444)],.044,light)
        oval('Sunrise brooch', chest, (0,-.505,.448), (.11,.047,.11), 'ffd36c')
    elif skin == 'mint':
        for side in (-1, 1):
            leaf = oval('Mint sprout', head, (side*.166,.025,1.25), (.14,.16,.29), main if side == 1 else dark, side*46)
            tube('Leaf vein', leaf, [(0,-.88,-.58),(0,-1,0),(0,-.65,.67)],.043,light)
            tube('Garden apron strap', chest, [(side*.34,-.29,.91),(side*.28,-.45,.72),(side*.20,-.485,.56)],.045,dark)
        oval('Linen garden apron', chest, (0,-.365,.52), (.43,.176,.40),light)
        block('Apron patch pocket', chest, (0,-.52,.455),(.40,.081,.195),.047,main)
        can = pivot('Watering can', find(root, 'Shoulder 1'), (.24,-.24,-.41))
        oval('Watering can bowl', can, (0,0,0),(.25,.198,.226),dark)
        tube('Can handle', can, [(-.16,0,.04),(-.23,0,.29),(0,0,.35),(.11,0,.17)],.034,main)
        tube('Garden spout', can, [(.16,0,-.05),(.33,0,.02),(.41,0,.174)],.068,dark)
        oval('Rose sprinkler head', can,(.42,0,.19),(.094,.088,.055),light,25)
    elif skin == 'astronaut':
        # The helmet straps sit in front of the raised frog eyes. The cell
        # render keeps the highlights and rim, while the fitting model also
        # includes the transparent glass surface.
        oval('Pressure shell',head,(0,.24,.42),(1.13,.69,.96),main)
        ring = [(1.17*cos(k*tau/20),-.555,.46+.93*sin(k*tau/20)) for k in range(21)]
        tube('Sealed porthole',head,ring,.073,dark)
        ring_lip = [(x,-.604,z) for x,y,z in ring]
        tube('Ceramic rim',head,ring_lip,.041,'d3f4ef')
        tube('Curved visor highlight',head,[(-.81,-.858,.92),(-.76,-.849,1.025),
                                             (-.62,-.824,1.12)],.031,'f6fffa')
        oval('Visor glint',head,(-.505,-.812,1.166),(.06,.02,.027),'f6fffa',-19)
        glass = oval('Pressure visor glass',head,(0,-.546,.46),(1.16,.58,.922),'b8f3f5')
        material = cloth('b8f3f5')
        material.use_nodes = True
        shader = material.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = material.diffuse_color
        shader.inputs['Roughness'].default_value = .17
        shader.inputs['Alpha'].default_value = .11
        material.surface_render_method = 'BLENDED'
        glass['fitting_glass'] = True
        glass.hide_render = True
        glass.display_type = 'WIRE'
        for side in (-1,1):
            oval('Helmet comms', head,(side*.973,0,.43),(.15,.29,.26),dark)
            oval('Comms cap', head,(side*1.07,-.02,.43),(.07,.22,.19),main)
            oval('Life support tank', chest,(side*.32,.44,.57),(.24,.24,.44),dark)
        block('Telemetry console',chest,(0,-.453,.58),(.65,.112,.33),.068,dark)
        oval('Signal lamp',chest,(-.175,-.529,.59),(.077,.035,.077),light)
        for z in (.53,.635):
            block('Console bar',chest,(.112,-.527,z),(.18,.025,.033),.012,'d5edf3')
    elif skin == 'bee':
        for side in (-1,1):
            tube('Feelers',head,[(side*.45,.01,.98),(side*.58,-.045,1.2),(side*.74,-.11,1.37)],.042,dark)
            oval('Pollen feeler',head,(side*.76,-.11,1.41),(.133,.12,.134),main)
            oval('Upper wing',chest,(side*.68,.22,.86),(.31,.095,.50),light,side*38)
            oval('Lower wing',chest,(side*.65,.28,.52),(.26,.09,.26), 'a8dddb',side*55)
        for z,r in ((.49,.625),(.75,.579)):
            oval('Cocoa stripe',chest,(0,.01,z),(r,.461 if z<.6 else .44,.113),dark)
    else:
        hat = pivot('Fisher rain hat', head,(.055,.035,1.055))
        hat.rotation_euler.y = radians(9)
        oval('Rain hat brim',hat,(0,0,0),(.95,.68,.133),main)
        oval('Rain hat crown',hat,(0,0,.12),(.59,.48,.266),main)
        oval('Waterproof band',hat,(0,0,.06),(.61,.49,.085),dark)
        oval('Rain cape',chest,(0,0,.55),(.74,.49,.445),main)
        tube('Cape opening',chest,[(0,-.415,.80),(0,-.492,.55),(0,-.406,.27)],.019,dark)
        for z,y in ((.71,-.464),(.54,-.494),(.37,-.46)):
            oval('Brass snap',chest,(.071,y,z),(.043,.025,.043),dark)
        for side in (-1,1):
            block('Cape pocket',chest,(side*.369,-.402,.456),(.235,.068,.157),.044,light)
            ankle=find(root,'Ankle '+str(side))
            oval('Boot cuff',ankle,(0,-.055,-.15),(.287,.278,.144),dark)
