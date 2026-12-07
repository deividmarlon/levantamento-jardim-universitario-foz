/* Adaptador JU: catálogo gerado do QGIS definitivo, sem dados da praça. */
if (window.JU_DATA) {
  var map = L.map('map', {zoomControl:false,maxZoom:22,minZoom:2});
  map.fitBounds(JU_DATA.bounds,{padding:[24,24]});
  L.control.zoom({position:'topleft'}).addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a> · <a href="https://qgis.org">QGIS</a>');
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxNativeZoom:19,maxZoom:22,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'});
  let list=[{id:'osm',name:'OpenStreetMap',kind:'base',layer:osm,color:'#c9cbcb',defaultOn:true}];
  let legends={};
  const units={mds_original:'m',mdt_original:'m',mds:'m',mdt:'m',mdsn:'m',hipsometria:'m',hillshade:'0–255, sem unidade',declividade_pct:'%',declividade_graus:'graus',declividade_classes:'%',orientacao:'graus',orientacao_classes:'graus',diag_mds:'m',diag_mdt:'m',curvas:'m',erro_real:'m',erro_ampliado:'m'};
  JU_DATA.layers.forEach((spec,i)=>{
    const pane='ju-'+spec.id;
    map.createPane(pane);
    map.getPane(pane).style.zIndex=spec.kind==='raster'?220+i:410+i;
    const unit=units[spec.id];
    const item={...spec,name:unit&&!spec.name.endsWith('('+unit+')')?spec.name+' ('+unit+')':spec.name,unit};
    if(spec.kind==='raster')item.download=window.JU_EXTRA?.downloads?.[spec.id];
    if(spec.kind==='raster') {
      item.layer=L.imageOverlay(spec.url,spec.bounds,{pane,interactive:false});
      item.layer.on('error',()=>{const status=document.getElementById('load-status');status.hidden=false;status.textContent='Não foi possível carregar '+item.name+'. Confira o arquivo de recurso.';});
      legends[item.id]=spec.legend;
    } else {
      const style=f=>({...spec.styles[String(f.id)]||spec.style,pane});
      item.layer=L.geoJSON(spec.geojson,{pane,style,pointToLayer:(f,ll)=>{
        const opts=style(f), shape=opts.shape;
        if(['triangle','square','diamond'].includes(shape)){
          const r=opts.radius||5,d=r*2; const marker=L.divIcon({className:'ju-point',iconSize:[d,d],iconAnchor:[r,r],html:`<span style="display:block;width:100%;height:100%;background:${opts.fillColor};opacity:${opts.fillOpacity};border:1px solid ${opts.color};clip-path:${shape==='triangle'?'polygon(50% 0,100% 100%,0 100%)':shape==='diamond'?'polygon(50% 0,100% 50%,50% 100%,0 50%)':'none'}"></span>`});
          return L.marker(ll,{icon:marker,pane,bubblingMouseEvents:true});
        }
        return L.circleMarker(ll,opts);
      },onEachFeature:(f,l)=>{
        if(spec.id==='curvas' && f.properties.tipo==='mestra' && f.properties.cota_m!=null)l.bindTooltip(String(f.properties.cota_m)+' m',{sticky:true});
      }});
    }
    list.push(item);
  });
  window.JU_MAP={layers:list,legends,bounds:JU_DATA.bounds};
}
