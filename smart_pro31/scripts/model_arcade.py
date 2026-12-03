"""Rebuild the Luck Works arcade. Run Blender in background with --python-exit-code 1."""
import json
import math
import struct
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

ROOT = Path(__file__).resolve().parents[1]
BLEND = ROOT / 'art/arcade.blend'
GLB = ROOT / 'src/media/arcade/cabinet.glb'
PNG = ROOT / 'docs/screenshots/arcade-model.png'
for path in (BLEND, GLB, PNG):
    path.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
S = bpy.context.scene
PI = math.pi
TAU = 2 * PI

def collection(name):
    c = bpy.data.collections.new(name)
    S.collection.children.link(c)
    return c

body = collection('01 | Coachwork')
head = collection('02 | Lamp crown and lettering')
roll = collection('03 | Reel mechanism')
control = collection('04 | Player controls')
printwork = collection('05 | Screen print and hardware')
studio = collection('06 | Studio - not exported')

def material(name, hexcode, metal=0.0, rough=.38, glow=0.0):
    def linear(v):
        v = int(v, 16) / 255
        return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4
    rgba = tuple(linear(hexcode[i:i+2]) for i in (0, 2, 4)) + (1,)
    m = bpy.data.materials.new(name)
    m.diffuse_color = rgba
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    for key, value in [('Base Color', rgba), ('Metallic', metal), ('Roughness', rough), ('Emission Color', rgba), ('Emission Strength', glow)]:
        p.inputs[key].default_value = value
    return m

ink = material('INK / black line', '161423', .12)
coal = material('Foundry / graphite', '30343C', .55)
plum = material('Enamel / blackberry', '4E286A', .25, .26)
violet = material('Enamel / violet', '8141B0', .22, .26)
lilac = material('Silkscreen / lilac', 'C88AF6')
brass = material('Machined / brass', 'EAA74B', .68, .26)
gold = material('Letterpress / gold', 'FFCA60', .22, .32)
cream = material('Warm ivory', 'FFF1C9', .08)
white = material('Reel stock / neutral white', 'FFFFFF', 0, .53)
chrome = material('Polished / chrome', 'DCE9F5', .91, .19)
jade = material('Screen ink / mint', '5FE0A2', .12)
red = material('Screen ink / vermilion', 'FF4C56', .14)
orange = material('Screen ink / tangerine', 'FA7839')
lamp = material('Lamp glass / honey', 'FFE1A0', .06, .23, 1.65)
berry = material('Bakelite / cherry', 'C62C50', .28, .2)

def obj(name, data, loc, c, parent=None):
    o = bpy.data.objects.new(name, data)
    c.objects.link(o)
    o.parent = parent
    o.location = loc
    return o

def mesh(name, vs, fs, mat, loc=(0,0,0), c=body, parent=None):
    d = bpy.data.meshes.new(name)
    d.from_pydata(vs, [], fs)
    d.materials.append(mat)
    d.update()
    return obj(name, d, loc, c, parent)

def bevel(o, radius):
    if radius:
        m = o.modifiers.new('Rolled edges', 'BEVEL')
        m.width, m.segments = radius, 3
        m = o.modifiers.new('Face weighted highlights', 'WEIGHTED_NORMAL')
        m.keep_sharp = True
    return o

def plate(name, poly, front, back, mat, c=body, radius=0):
    # Front profiles are in X/Z, with visible faces towards Blender -Y.
    if sum(x*q-z*p for (x,z),(p,q) in zip(poly, poly[1:]+poly[:1])) < 0:
        poly = poly[::-1]
    n = len(poly)
    vs = [(x,y,z) for y in (front,back) for x,z in poly]
    fs = [tuple(range(n)),tuple(reversed(range(n,2*n)))]
    fs += [((i+1)%n,i,i+n,(i+1)%n+n) for i in range(n)]
    return bevel(mesh(name,vs,fs,mat,c=c),radius)

def box(name, loc, dims, mat, c=body, radius=.018, parent=None):
    a,b,h = [v*.5 for v in dims]
    vs = [(x,y,z) for z in (-h,h) for y in (-b,b) for x in (-a,a)]
    fs = [(0,2,3,1),(4,5,7,6),(0,1,5,4),(1,3,7,5),(3,2,6,7),(2,0,4,6)]
    return bevel(mesh(name,vs,fs,mat,loc,c,parent),radius)

def tube(name, a, b, radius, mat, c, parent=None, n=32, edge=.004):
    # Bake the axis into vertices: the movable objects keep identity local rotation.
    a,b = Vector(a),Vector(b)
    mid, axis = (a+b)*.5, (b-a).normalized()
    ref = Vector((0,0,1)) if abs(axis.z)<.95 else Vector((1,0,0))
    u = axis.cross(ref).normalized(); v = axis.cross(u)
    vs = [tuple(end-mid+radius*(math.cos(TAU*i/n)*u+math.sin(TAU*i/n)*v)) for end in (a,b) for i in range(n)]
    fs = [tuple(reversed(range(n))),tuple(range(n,n*2))] + [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    o = mesh(name,vs,fs,mat,mid,c,parent)
    for f in list(o.data.polygons)[2:]: f.use_smooth = True
    return bevel(o,edge)

def orb(name, loc, scale, mat, c, parent=None):
    n,k=20,10
    vs=[(0,0,-scale[2])] + [(scale[0]*math.cos(TAU*j/n)*math.sin(PI*i/k),scale[1]*math.sin(TAU*j/n)*math.sin(PI*i/k),-scale[2]*math.cos(PI*i/k)) for i in range(1,k) for j in range(n)] + [(0,0,scale[2])]
    fs=[(0,1+(j+1)%n,1+j) for j in range(n)]
    for i in range(k-2):
        s=1+i*n
        fs += [(s+j,s+(j+1)%n,s+(j+1)%n+n,s+j+n) for j in range(n)]
    s=1+(k-2)*n
    fs += [(s+j,s+(j+1)%n,len(vs)-1) for j in range(n)]
    o=mesh(name,vs,fs,mat,loc,c,parent)
    for p in o.data.polygons: p.use_smooth=True
    return o

def label(name, text, x, y, z, size, mat, c, spacing=1.0, shear=0):
    f=bpy.data.curves.new(name,'FONT'); f.body=text; f.align_x='CENTER'; f.align_y='CENTER'
    f.size=size; f.space_character=spacing; f.shear=shear; f.extrude=.0017; f.bevel_depth=.00045; f.resolution_u=5
    f.materials.append(mat); o=obj(name,f,(x,y,z),c); o.rotation_euler.x=PI/2
    return o

def crown_profile(w, bottom, shoulder, rise):
    return [(-w,bottom),(w,bottom)] + [(w*math.cos(PI*i/40),shoulder+rise*math.sin(PI*i/40)) for i in range(41)]

# Separate laminations create true ink outlines, including in a plain GLB viewer.
box('Plinth_Ink',(0,-.015,.105),(1.96,1.37,.21),ink,radius=.065)
box('Plinth_Casting',(0,-.015,.156),(1.90,1.32,.18),coal,radius=.044)
box('Plinth_BrassSeam',(0,-.015,.245),(1.83,1.25,.042),brass,radius=.018)
plate('Cabinet_ArchedMonocoque',crown_profile(.89,.25,3.22,.78),-.30,.54,ink,radius=.045)
plate('Cabinet_PurpleCasting',crown_profile(.855,.274,3.22,.74),-.337,.494,plum,radius=.032)
plate('Front_GoldKeyline',crown_profile(.816,.32,3.20,.719),-.367,-.329,brass,radius=.010)
plate('Front_VioletFascia',crown_profile(.794,.35,3.19,.701),-.390,-.355,violet,radius=.014)
for s in (-1,1):
    box('Side_RubRail',(.88*s,.14,1.26),(.036,.65,1.85),coal,radius=.015)
    box('Side_RailInlay',(.90*s,.14,1.26),(.012,.59,1.68),plum,radius=.005)
    for j in range(6):
        q=box('Side_Louvre',(.91*s,.14,.68+j*.081),(.014,.42,.029),ink,printwork,.006); q.rotation_euler.x=-.095
    for j in range(3):
        q=box('Side_RallySlash',(.868*s,.09+j*.13,2.82),(.060,.052,.43-j*.07),[brass,jade,lilac][j],printwork,.007); q.rotation_euler.x=-.44

plate('Marquee_Ink',crown_profile(.74,2.976,3.22,.639),-.440,-.382,ink,head,.016)
plate('Marquee_Gilt',crown_profile(.707,3.008,3.22,.607),-.454,-.430,brass,head,.009)
plate('Marquee_Aubergine',crown_profile(.683,3.033,3.22,.579),-.467,-.448,plum,head,.008)
for i in range(15):
    t=PI*(.035+.93*i/14); x=.757*math.cos(t); z=3.205+.683*math.sin(t)
    tube('LampSocket_%02d'%i,(x,-.409,z),(x,-.462,z),.039,brass,head,n=16)
    orb('Bulb_%02d'%i,(x,-.467,z),(.030,.029,.030),lamp,head)
label('Marquee_LetterShadow','LUCK WORKS',.009,-.477,3.335,.207,ink,head,.97,.13)
label('Marquee_LetterGold','LUCK WORKS',0,-.487,3.35,.207,gold,head,.97,.13)
label('Marquee_Imprint','P R I Z E   M A C H I N E',0,-.484,3.132,.060,cream,head)

# Vector print plates: each layer is editable mesh geometry; no fonts, textures or SVG files are needed at runtime.
crown=[(-.94,.49),(-.40,.13),(-.07,.90),(.28,.18),(.94,.65),(.71,-.55),(-.71,-.55)]
heart=[(0,-.85),(-.19,-.65),(-.72,-.10),(-.81,.16),(-.77,.40),(-.62,.60),(-.40,.66),(-.18,.58),(-.04,.43),(.17,.65),(.40,.72),(.63,.66),(.77,.49),(.82,.25),(.76,.03),(.59,-.20)]
star=[((1 if i%2==0 else .455)*math.sin(TAU*i/10+.10),(1 if i%2==0 else .455)*math.cos(TAU*i/10+.10)) for i in range(10)]
def resized(shape,k): return [(x*k,z*k) for x,z in shape]
def shifted(shape,dx,dz): return [(x+dx,z+dz) for x,z in shape]
def glyph(kind):
    if kind==0:
        return [(ink,crown),(jade,resized(crown,.83)),(ink,[(-.66,-.30),(.71,-.30),(.66,-.57),(-.60,-.57)]),(violet,[(-.54,-.37),(.54,-.37),(.50,-.48),(-.53,-.48)]),(violet,[(-.17,.03),(-.03,.21),(.12,.03),(-.03,-.15)])]
    if kind==1:
        return [(ink,[(-1,.37),(-.33,.40),(-.47,.26),(-1.12,.28)]),(orange,[(-1.08,.01),(-.46,.06),(-.37,-.05),(-.90,-.09)]),(ink,[(-.95,-.21),(-.48,-.19),(-.45,-.28),(-.80,-.29)]),(ink,heart),(red,resized(heart,.84)),(cream,[(-.60,.22),(-.51,.41),(-.40,.45),(-.37,.39),(-.49,.20)])]
    return [(ink,star),(orange,resized(star,.84)),(gold,shifted(resized(star,.66),-.04,.045)),(cream,[(-.20,.11),(-.02,.61),(.03,.23)])]

def artwork(name,layers,project,c,parent=None):
    vs=[]; fs=[]; indices=[]; mats=[]
    for layer,(mat,poly) in enumerate(layers):
        if mat not in mats: mats.append(mat)
        pts=[Vector((x,z,0)) for x,z in poly]
        for tri in tessellate_polygon([pts]):
            a,b,d=[poly[i] for i in tri]
            if (b[0]-a[0])*(d[1]-a[1])<(b[1]-a[1])*(d[0]-a[0]): b,d=d,b
            base=len(vs); vs.extend(project(x,z,layer) for x,z in (a,b,d)); fs.append((base,base+1,base+2)); indices.append(mats.index(mat))
    o=mesh(name,vs,fs,mats[0],c=c,parent=parent)
    for mat in mats[1:]: o.data.materials.append(mat)
    for f,idx in zip(o.data.polygons,indices): f.material_index=idx
    return o

def flat_art(name,kind,x,y,z,scale,c):
    return artwork(name,glyph(kind),lambda u,v,l:(x+scale*u,y-l*.00075,z+scale*v),c)
flat_art('Marquee_HouseCrown',0,0,-.486,3.615,.131,head)
for side in (-1,1):
    for j in range(3):
        x=side*(.23+j*.075); z=3.595+.012*j
        plate('Marquee_Ray',[(x-.020,z),(x+.020,z),(x+.034,z+.018),(x-.008,z+.018)],-.482,-.471,brass,head,.001)

# Open reel well: only rails at the perimeter, no glass blocking a web overlay.
box('Window_DeepInk',(0,-.438,2.50),(1.61,.127,.79),ink,roll,.062)
box('Window_Interior',(0,-.51,2.50),(1.48,.05,.72),coal,roll,.040)
for z in (2.168,2.832):
    box('Window_Lip',(0,-.563,z),(1.58,.30,.118),ink,roll,.026)
    box('Window_BrassBead',(0,-.699,z),(1.53,.036,.082),brass,roll,.015)
    box('Window_IvoryPinstripe',(0,-.719,z+.016),(1.40,.008,.013),cream,roll,.003)
for x in (-.746,.746):
    box('Window_Jamb',(x,-.553,2.50),(.106,.29,.62),ink,roll,.022)
    box('Window_JambGold',(x,-.698,2.50),(.064,.026,.605),brass,roll,.011)
    s=1 if x<0 else -1
    plate('Payline_Pointer',[(x-.04*s,2.55),(x+.057*s,2.50),(x-.04*s,2.45)],-.723,-.709,red,roll,.003)
for x in (-.204,.204): box('Window_Divider',(x,-.552,2.50),(.033,.27,.60),ink,roll,.012)

R=.300; W=.356; RY=-.460; RZ=2.500
for index,(side,x) in enumerate(zip('LCR',(-.408,0,.408))):
    o=tube('Reel_'+side,(x-W/2,RY,RZ),(x+W/2,RY,RZ),R,white,roll,n=80,edge=0)
    o['radius']=R; o['width']=W; o['overlayFrontZ']=.770
    # A slight tangent projection keeps every layer outside the drum. Only this child is hidden when replacing the art.
    def on_reel(u,v,l):
        return (.128*u,-(R+.0015+l*.00065),.128*v)
    art=artwork('PrizeArt_'+side,glyph(index),on_reel,roll,o)
    art['replaceable']=True
    for stop in range(1,4):
        a=artwork('PrizeArt_'+side+'_Stop'+str(stop),glyph((index+stop)%3),on_reel,roll,o)
        a.rotation_euler.x=stop*PI/2

# Controls have independent origins, so controls can be animated without moving the fascia.
box('Console_Ink',(0,-.508,1.90),(1.77,.61,.24),ink,control,.065)
box('Console_Molding',(0,-.508,1.927),(1.71,.585,.187),plum,control,.045)
box('Console_BrassEdge',(0,-.797,1.931),(1.58,.018,.040),brass,control,.008)
tube('Button_Bezel',(.466,-.602,2.011),(.466,-.602,2.037),.135,brass,control)
tube('Button_Gasket',(.466,-.602,2.036),(.466,-.602,2.052),.111,ink,control)
tube('Button',(.466,-.602,2.049),(.466,-.602,2.095),.094,red,control,edge=.012)
label('Console_Plate','P U S H   /   P L A Y',-.24,-.810,1.945,.047,cream,control)
for i in range(3):
    box('Console_Step',(-.46+i*.114,-.601,2.025),(.082,.185,.011),[jade,gold,red][i],control,.005)

pivot=obj('LeverPivot',None,(.911,-.04,2.12),control); pivot.empty_display_type='ARROWS'; pivot.empty_display_size=.12
pivot['pressAxis']='local +X'; pivot['suggestedTravelRad']=.90
tube('Lever_Axle',(-.075,0,0),(.119,0,0),.127,chrome,control,pivot)
tube('Lever_Hub',(.066,0,0),(.149,0,0),.100,ink,control,pivot)
tube('Lever_HubCap',(.140,0,0),(.156,0,0),.070,brass,control,pivot)
tube('Lever_ChromeRod',(.104,0,.043),(.124,-.145,.778),.032,chrome,control,pivot)
tube('Lever_Collar',(.122,-.130,.694),(.124,-.143,.772),.049,brass,control,pivot)
orb('Lever_Knob',(.124,-.147,.800),(.104,.104,.111),berry,control,pivot)

box('ServiceDoor_Ink',(0,-.408,1.050),(1.48,.062,1.35),ink,radius=.051)
box('ServiceDoor_Enamel',(0,-.449,1.053),(1.41,.063,1.28),plum,radius=.042)
box('ServiceDoor_CreamRule',(0,-.484,1.475),(1.20,.009,.012),brass,radius=.003)
label('Drawer_Sign','T I C K E T S',0,-.491,1.555,.090,cream,printwork)
box('Dispenser_HeavyBezel',(0,-.495,1.255),(1.08,.105,.298),ink,radius=.035)
box('Dispenser_CastSurround',(0,-.551,1.271),(1.01,.052,.232),brass,radius=.019)
box('Dispenser_Throat',(0,-.582,1.280),(.83,.026,.113),ink,radius=.015)
exit_node=obj('TicketExit',None,(0,-.605,1.258),control); exit_node.empty_display_size=.08
box('Dispenser_ReturnLip',(0,-.580,1.177),(.872,.123,.035),chrome,radius=.009)
label('Service_Serial','L W   /   0 3',.11,-.495,.637,.067,gold,printwork)
for j in range(4):
    box('Service_Vent',(.12,-.486,.762+j*.055),(.52-.045*j,.013,.022),ink,printwork,.005)
flat_art('Service_PrinterStar',2,-.44,-.494,.814,.140,printwork)

# Halftone is a single geometric print plate, not dozens of draw calls.
dots=[]
for s in (-1,1):
    for row in range(9):
        for col in range(4):
            x=s*(.665-col*.043); z=.547+row*.064+(col%2)*.027
            r=.005+.0025*max(0,3-col)+.001*math.sin(row)
            dots.append((lilac,[(x+r*math.cos(TAU*i/10),z+r*math.sin(TAU*i/10)) for i in range(10)]))
artwork('Silk_Halftone',dots,lambda x,z,l:(x,-.484,z),printwork)
for x in (-.643,.643):
    for z in (.445,1.645):
        tube('Door_BrassRivet',(x,-.479,z),(x,-.499,z),.025,brass,printwork,n=16)
        q=box('Door_ScrewSlot',(x,-.500,z),(.028,.003,.005),ink,printwork,.0008); q.rotation_euler.y=.57
for s in (-1,1):
    for j in range(3):
        x=s*(.47+j*.058); z=3.10+.009*j
        plate('Ink_GraffitiFlick',[(x-.026,z-.011),(x+.002,z+.046),(x+.023,z+.050),(x+.001,z-.006)],-.481,-.469,[jade,gold,lilac][j],printwork,.001)

# The studio is saved in the .blend but omitted from the GLB and its bounds.
backdrop=material('Studio / muted petrol','344F56',0,.82)
box('Studio_Floor',(0,0,-.067),(200,200,.13),backdrop,studio,0)
def aim(o,at): o.rotation_euler=(Vector(at)-o.location).to_track_quat('-Z','Y').to_euler()
def area(name,loc,energy,color,size,at):
    d=bpy.data.lights.new(name,'AREA'); d.energy=energy; d.color=color; d.shape='DISK'; d.size=size
    o=obj(name,d,loc,studio); aim(o,at)
area('Large warm softbox',(-3.5,-4.5,6.6),570,(1,.84,.69),4,(0,0,1.9))
area('Front silk',(2.6,-4.2,4.3),430,(.81,.90,1),3,(0,0,2))
area('Honey rim',(2.2,2.8,5.5),760,(1,.74,.42),2.4,(0,0,2.5))
area('Cool kicker',(-3,2.2,3.6),530,(.48,.73,1),3,(0,0,2))
cam=obj('Studio_Camera',bpy.data.cameras.new('Cabinet portrait'),(3.00,-9.9,4.05),studio); aim(cam,(.025,-.085,1.98))
cam.data.type='ORTHO'; cam.data.ortho_scale=4.90; S.camera=cam
S.world=bpy.data.worlds.new('Studio ambient'); S.world.use_nodes=True
S.world.node_tree.nodes.get('Background').inputs[0].default_value=(.42,.48,.57,1)
S.world.node_tree.nodes.get('Background').inputs[1].default_value=.42
S.render.engine='CYCLES'; S.cycles.device='CPU'; S.cycles.samples=12; S.cycles.use_denoising=True
S.render.resolution_x=840; S.render.resolution_y=1000; S.render.resolution_percentage=100
S.render.image_settings.file_format='PNG'; S.render.filepath='//../docs/screenshots/arcade-model.png'
S.view_settings.view_transform='AgX'
for a in bpy.context.screen.areas:
    if a.type=='VIEW_3D': a.spaces.active.region_3d.view_perspective='CAMERA'; a.spaces.active.shading.color_type='MATERIAL'
bpy.context.view_layer.update()
bpy.ops.wm.save_as_mainfile(filepath=str(BLEND),relative_remap=False)
# Freeze just the export copy of the font objects: native text stays editable in the saved file.
model=[o for c in (body,head,roll,control,printwork) for o in c.objects]
bpy.ops.object.select_all(action='DESELECT')
for o in model:
    if o.type=='FONT': o.select_set(True); bpy.context.view_layer.objects.active=o
if bpy.context.selected_objects: bpy.ops.object.convert(target='MESH')
bpy.ops.object.select_all(action='DESELECT')
for c in (body,head,roll,control,printwork):
    for o in c.objects: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(GLB),export_format='GLB',use_selection=True,export_yup=True,export_apply=True,export_extras=True,export_cameras=False,export_lights=False,export_animations=False)
with GLB.open('rb') as f:
    assert f.read(4)==b'glTF'; f.seek(12); size,tag=struct.unpack('<I4s',f.read(8)); data=json.loads(f.read(size))
nodes={n['name']:n for n in data['nodes']}
for name in ('Reel_L','Reel_C','Reel_R','Button','LeverPivot','TicketExit','PrizeArt_L','PrizeArt_C','PrizeArt_R','Bulb_00'):
    assert name in nodes, name
assert 'Studio_Floor' not in nodes and not any('uri' in b for b in data['buffers'])
print('ARCADE_ASSETS_READY',BLEND,GLB,flush=True)
S.render.filepath=str(PNG); bpy.ops.render.render(write_still=True)
print('ARCADE_PREVIEW_READY',PNG,flush=True)
