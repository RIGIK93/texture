# Draws the logo into icon.svg and the sidebar copy in index.html. Run `npm run logo`, which also renders icon.png.
import math, re, sys
C=128; ink='#9c5a1c'; pitch=58; w=30; ks=[-1,0,1]; n=14; amp=6; Ri=90; Ro=110; sw=4
o=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="512" height="512">',f'''<defs>
  <clipPath id="fill"><circle cx="128" cy="128" r="{Ri+1}"/></clipPath>
  <radialGradient id="jam" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="#c8462c"/><stop offset="1" stop-color="#7a1f15"/></radialGradient>
  <linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5c97c"/><stop offset="1" stop-color="#dd9a45"/></linearGradient>
  <linearGradient id="v" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f5c97c"/><stop offset="1" stop-color="#dd9a45"/></linearGradient>
</defs>''',
f'<circle cx="128" cy="128" r="{Ri+3}" fill="url(#jam)"/>',
f'<g clip-path="url(#fill)"><g transform="rotate(45 128 128)" stroke="{ink}" stroke-width="{sw}">']
for k in ks: o.append(f'<rect x="-20" y="{C+k*pitch-w/2}" width="296" height="{w}" fill="url(#h)"/>')
for k in ks: o.append(f'<rect x="{C+k*pitch-w/2}" y="-20" width="{w}" height="296" fill="url(#v)"/>')
for i in ks:
    for j in ks:
        if (i+j)%2==0:
            x=C+j*pitch-w/2-3; y=C+i*pitch-w/2
            o.append(f'<rect x="{x}" y="{y}" width="{w+6}" height="{w}" fill="url(#h)" stroke="none"/><path d="M{x} {y}h{w+6}M{x} {y+w}h{w+6}" fill="none"/>')
o.append('</g></g>')
pts=[]
for k in range(n*16):
    a=2*math.pi*k/(n*16)
    r=Ro-amp*(1-abs(math.cos(n*a/2)))**1.2
    pts.append((C+r*math.cos(a),C+r*math.sin(a)))
outer='M'+'L'.join(f'{x:.1f} {y:.1f}' for x,y in pts)+'Z'
inner=f'M{C+Ri} {C}A{Ri} {Ri} 0 1 0 {C-Ri} {C}A{Ri} {Ri} 0 1 0 {C+Ri} {C}Z'
o.append(f'<path d="{outer}{inner}" fill="#e6a752" fill-rule="evenodd" stroke="{ink}" stroke-width="{sw}" stroke-linejoin="round"/>')
o.append('</svg>')
svg='\n'.join(o)+'\n'
out=sys.argv[1] if len(sys.argv)>1 else 'icon.svg'
open(out,'w').write(svg)
if len(sys.argv)>2:  # also update the sidebar copy in index.html
    inline=svg
    for i in ['fill','jam','h','v']:
        inline=inline.replace(f'id="{i}"',f'id="logo-{i}"').replace(f'url(#{i})',f'url(#logo-{i})')
    inline=re.sub(r'>\s+<','><',inline.replace('width="512" height="512"','class="mark" width="22" height="22" aria-hidden="true"')).strip()
    h=open(sys.argv[2]).read()
    h,c=re.subn(r'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" class="mark".*?</svg>',lambda m: inline,h,flags=re.S)
    assert c==1
    open(sys.argv[2],'w').write(h)
