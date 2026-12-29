from PIL import Image,ImageDraw
from pathlib import Path
# Original logo geometric paths, rendered into Windows ICO resource.
scale=8
im=Image.new('RGBA',(64*scale,64*scale),(0,0,0,0)); d=ImageDraw.Draw(im)
purple='#6455af'; pale='#f1eefb'
def pt(a): return tuple(round(x*scale) for x in a)
def circle(x,y,r,color): d.ellipse(pt((x-r,y-r,x+r,y+r)),fill=color)
def line(a,b,w,color):
    d.line([pt(a),pt(b)],width=round(w*scale),fill=color);circle(*a,w/2,color);circle(*b,w/2,color)
d.rounded_rectangle(pt((1,1,63,63)),radius=13*scale,fill=pale)
line((12,14),(39,32),6.5,purple);line((39,32),(12,50),6.5,purple)
circle(12,14,8,purple);circle(39,32,8.5,purple);circle(12,50,8,purple);line((39,50),(56,50),6,purple)
im=im.resize((256,256),Image.Resampling.LANCZOS)
im.save(Path(__file__).with_name('CLI-Graph.ico'),sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
