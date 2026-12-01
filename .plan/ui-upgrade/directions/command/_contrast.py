"""Computes WCAG contrast for key token pairs, parsed from command.css. Run: python _contrast.py"""
import re, sys
css = open(__file__.replace('_contrast.py','command.css'), encoding='utf8').read()
def block(sel_re):
    m = re.search(sel_re + r'\s*\{(.*?)\n\}', css, re.S)
    return dict(re.findall(r'(--[\w-]+):\s*(#[0-9a-fA-F]{6})', m.group(1)))
dark = block(r':root,\n\[data-theme="dark"\]')
light = dict(dark); light.update(block(r'\[data-theme="light"\]'))
def lum(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    c=[x/12.92 if x<=0.03928 else ((x+0.055)/1.055)**2.4 for x in c]
    return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2]
def cr(a,b):
    la,lb=lum(a),lum(b); 
    if la<lb: la,lb=lb,la
    return (la+0.05)/(lb+0.05)
pairs=[]
for t in ['--text','--text-heading','--text-muted','--text-subtle']:
    for bg in ['--bg-base','--bg-surface','--bg-raised','--bg-input','--bg-hover','--bg-selected','--accent-tint','--sidebar-bg']:
        pairs.append((t,bg,4.5))
for t,bg in [('--sidebar-text','--sidebar-bg'),('--sidebar-text-muted','--sidebar-bg'),('--sidebar-text-muted','--sidebar-hover-bg'),('--sidebar-active-text','--sidebar-active-bg'),('--sidebar-text','--sidebar-hover-bg'),
             ('--text-on-accent','--accent'),('--text-on-accent','--accent-hover'),('--accent-text','--bg-surface'),('--accent-text','--bg-base'),('--accent-text','--accent-tint'),('--accent-text','--bg-hover'),
             ('--success','--success-tint'),('--warning','--warning-tint'),('--danger','--danger-tint'),('--info','--info-tint'),
             ('--success','--bg-surface'),('--danger','--bg-surface'),('--warning','--bg-surface'),('--text-on-accent','--danger'),
             ('--tier-1','--tier-1-tint'),('--tier-2','--tier-2-tint'),('--tier-3','--tier-3-tint'),('--tier-4','--tier-4-tint'),
             ('--tier-3','--bg-surface'),('--tier-1','--bg-surface'),('--tier-2','--bg-surface'),('--tier-4','--bg-surface'),
             ('--text','--danger-tint'),('--text','--warning-tint'),('--text-muted','--warning-tint')]:
    pairs.append((t,bg,4.5))
for s in ['critical','high','medium','low','info']:
    pairs.append((f'--sev-{s}-text',f'--sev-{s}-tint',4.5))
    pairs.append((f'--sev-{s}-text','--bg-surface',4.5))
    pairs.append((f'--sev-{s}-solid','--bg-surface',3.0))  # non-text indicator
    pairs.append(('--text',f'--sev-{s}-tint',4.5))
fail=0
for name,th in (('dark',dark),('light',light)):
    print('==',name)
    for t,bg,need in pairs:
        r=cr(th[t],th[bg])
        if r<need:
            fail+=1; print(f'FAIL {t} on {bg}: {r:.2f} (need {need})')
    # print a few key ones
    for t,bg in [('--text-muted','--bg-surface'),('--text-subtle','--bg-raised'),('--text-subtle','--bg-surface'),('--sev-critical-text','--sev-critical-tint'),('--accent-text','--accent-tint')]:
        print(f'  {t} on {bg}: {cr(th[t],th[bg]):.2f}')
print('failures:',fail)
