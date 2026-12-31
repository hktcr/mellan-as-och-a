// GRS80 / SWEREF 99 TM (EPSG:3006); tested against PROJ on the actual map.
export function project(lon,lat){
 if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lat)>84||Math.abs(lon-15)>30)return null;
 const a=6378137,f=1/298.257222101,e2=f*(2-f),ep=e2/(1-e2),k=.9996,toRad=Math.PI/180;
 const p=lat*toRad,d=(lon-15)*toRad,s=Math.sin(p),c=Math.cos(p),t=Math.tan(p),N=a/Math.sqrt(1-e2*s*s),T=t*t,C=ep*c*c,A=c*d;
 const M=a*((1-e2/4-3*e2**2/64-5*e2**3/256)*p-(3*e2/8+3*e2**2/32+45*e2**3/1024)*Math.sin(2*p)+(15*e2**2/256+45*e2**3/1024)*Math.sin(4*p)-(35*e2**3/3072)*Math.sin(6*p));
 return [500000+k*N*(A+(1-T+C)*A**3/6+(5-18*T+T*T+72*C-58*ep)*A**5/120),k*(M+N*t*(A*A/2+(5-T+9*C+4*C*C)*A**4/24+(61-58*T+T*T+600*C-330*ep)*A**6/720))];
}
function distSegmentSquared(x,y,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],l=dx*dx+dy*dy;const u=l?Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/l)):0;return (x-a[0]-u*dx)**2+(y-a[1]-u*dy)**2;}
export function ringRelation(x,y,ring){let inside=false,ds=Infinity;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[j],b=ring[i];ds=Math.min(ds,distSegmentSquared(x,y,a,b));if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return {inside,distance:Math.sqrt(ds),boundary:ds<1e-10};}
export function geometryRelation(point,multi){let inside=false,distance=Infinity;const [x,y]=point;for(const polygon of multi){let outer=false,hole=false,isBoundary=false;for(let i=0;i<polygon.length;i++){const r=ringRelation(x,y,polygon[i]);distance=Math.min(distance,r.distance);if(r.boundary)isBoundary=true;if(i===0)outer=r.inside;else if(r.inside)hole=true;}if(isBoundary||outer&&!hole)inside=true;}return {inside,distance};}
export function classify(fix,zones,now=Date.now(),margin=30,allowStale=false){
 if(!fix||!Number.isFinite(fix.lat)||!Number.isFinite(fix.lon)||Math.abs(fix.lat)>90||Math.abs(fix.lon)>180||!Number.isFinite(fix.accuracy)||fix.accuracy<=0||!Number.isFinite(fix.timestamp))return {status:'unknown',reason:'invalid'};
 if(!allowStale&&(now-fix.timestamp>60000||now-fix.timestamp< -10000))return {status:'unknown',reason:'stale'};
 // Great-circle conservative exclusion from reference center, well outside projected map.
 const rad=Math.PI/180;const dlat=(fix.lat-56.075)*rad,dlon=(fix.lon-13.13)*rad;
 const q=Math.sin(dlat/2)**2+Math.cos(56.075*rad)*Math.cos(fix.lat*rad)*Math.sin(dlon/2)**2;
 const d=6371008.8*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,q))));
 if(d>90000+fix.accuracy+margin)return {status:'outside',nominal:'outside',inside:false,far:true,point:null,distance:null};
 const p=project(fix.lon,fix.lat);if(!p)return {status:'unknown',reason:'projection'};
 const a=geometryRelation(p,zones.as),b=geometryRelation(p,zones.a),u=geometryRelation(p,zones.union);
 const nominal=a.inside&&b.inside?'both':a.inside?'as':b.inside?'a':u.inside?'middle':'outside';
 const r=fix.accuracy+margin;let status;
 if(u.distance<=r)status='uncertain';
 else if(!u.inside)status='outside';
 else if(Math.min(a.distance,b.distance)<=r)status='category';
 else status=nominal;
 return {status,nominal,inside:u.inside,point:p,distance:u.distance,distAs:a.distance,distA:b.distance,margin:r};
}
