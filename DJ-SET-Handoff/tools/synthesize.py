import numpy as np, wave
from pathlib import Path
out=Path("synthetic-wav")
out.mkdir(exist_ok=False)
for i,bpm in enumerate([116,118,120,122,124,126,123,119]):
 s=24000; t=np.arange(128*s)/s; b=t*bpm/60; k=b%1
 rng=np.random.default_rng(i); n=rng.normal(size=len(t)); h=np.diff(n,prepend=0)
 f=[55,49,65.41,55,73.42,49,55,65.41][i]
 kick=np.sin(6.283*(50*k+2.5*(1-np.exp(-34*k))))*np.exp(-10*k)*(.65+.32*(b%4<1))
 bass=np.sin(6.283*f*t)*(.1+.32*np.sin(np.pi*k)**2)
 hat=h*np.exp(-30*((b*[1,2,2,3,4,4,3,1][i]+.5)%1))*(.028+.019*i)
 clap=n*.14*np.exp(-17*((b+1)%2))
 pad=sum(np.sin(2*np.pi*t*f*j) for j in [2,3,4,6,7])*.026*(1+.6*np.sin(t))
 side=(np.sin(2*np.pi*t*f*4.01)*.14+hat*.7)*[0,.32,.8,1.1,.5,1.4,1.05,.18][i]
 mono=kick+bass+pad+hat+clap
 env=np.interp(t,[0,.02,16,112,127.95,128],[0,[.78,.83,.92,.45,.92,.83,.65,.92][i],1,1,[.8,.91,.65,.96,.9,.55,.42,.7][i],0])
 env*=np.interp(t,[0,26,44,58,63,78,95,110,128],[1,1,.92,.45+.05*i,.7,1,.97,.95,1]); mono-=kick*((t>48)&(t<59))*.95; mono+=.06*np.sin(2*np.pi*t*f*3)*np.sin(np.pi*b/4)**2; a=np.tanh(np.array([mono+side,mono-side]).T*[.8,1.1,1.3,1.6,2,2.4,1.8,1][i])*env[:,None]*[.37,.45,.55,.68,.7,.86,.62,.41][i]
 with wave.open(str(out / (str(i)+".wav")),"wb") as w:
  w.setparams((2,2,s,0,'NONE',''));w.writeframes((a*32000).astype('<i2').tobytes())
