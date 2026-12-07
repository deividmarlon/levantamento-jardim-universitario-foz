/* Levantamento Jardim Universitário — interface adaptada da Praça Cidade Nova V4.
 * Mapa-base online OpenStreetMap.
 * Os rasters renderizados pelo PyQGIS são PNG RGBA; não contêm valores físicos
 * (altitude/declividade), portanto só se identificam canais e cor do pixel.
 */
(function () {
  'use strict';

  if (!window.JU_MAP) return;
  var layers = window.JU_MAP.layers;
  var rasterLegends = window.JU_MAP.legends;
  var identifyEnabled = false;
  var byId = {};
  layers.forEach(function(item){ byId[item.id] = item; });
  var results = document.getElementById('identify-results');
  var cache = {};
  var pixelCanvas = document.createElement('canvas');
  pixelCanvas.width = 1; pixelCanvas.height = 1;
  var pxctx = pixelCanvas.getContext('2d', {willReadFrequently:true});
  var lastClickToken = 0;
  var lastPoint = null;
  var lastFeature = null;

  // Para não sobrepor uma ortofoto com três rasters opacos na visualização inicial.
  layers.forEach(function(item) {
    if (item.defaultOn && !map.hasLayer(item.layer)) map.addLayer(item.layer);
    if (!item.defaultOn && map.hasLayer(item.layer)) map.removeLayer(item.layer);
  });

  // Compatibilidade com coordenadas em graus e projeção do mapa (EPSG:3857).
  function imageLocation(item, latlng, img) {
    var b = item.layer.getBounds();
    if (!b.contains(latlng)) return null;
    var nw = map.options.crs.project(b.getNorthWest());
    var se = map.options.crs.project(b.getSouthEast());
    var p = map.options.crs.project(latlng);
    var nx = (p.x - nw.x) / (se.x - nw.x);
    var ny = (p.y - nw.y) / (se.y - nw.y);
    var col = Math.floor(nx * img.naturalWidth);
    var row = Math.floor(ny * img.naturalHeight);
    if (col < 0 || row < 0 || col >= img.naturalWidth || row >= img.naturalHeight) return null;
    return {col:col, row:row};
  }

  function loadImage(item) {
    if (cache[item.id]) return cache[item.id];
    cache[item.id] = new Promise(function(resolve, reject) {
      var image = new Image();
      image.onload = function () {resolve(image);};
      image.onerror = function () {delete cache[item.id];reject(new Error('Falha ao carregar raster'));};
      image.src = item.url;
    });
    return cache[item.id];
  }

  async function readRaster(item, latlng) {
    try {
      var image = await loadImage(item);
      var coords = imageLocation(item, latlng, image);
      if (!coords) return {state:'outside'};
      pxctx.clearRect(0, 0, 1, 1);
      pxctx.drawImage(image, coords.col, coords.row, 1, 1, 0, 0, 1, 1);
      var rgba = Array.from(pxctx.getImageData(0,0,1,1).data);
      if (rgba[3] === 0) return {state:'nodata', coords:coords};
      var hex = '#' + rgba.slice(0, 3).map(function(x){return x.toString(16).padStart(2, '0');}).join('').toUpperCase();
      return {state:'ok', rgba:rgba, hex:hex, coords:coords};
    } catch (err) {
      return {state:'error', message:err.message};
    }
  }

  function node(tag, cls, value) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (value !== undefined && value !== null) e.textContent = String(value);
    return e;
  }
  function makeInfoBox(title, badge) {
    var box=node('section','info-box');
    var h=node('h3','',title);
    if (badge) h.appendChild(node('span','pill',badge));
    box.appendChild(h);
    return box;
  }
  function fieldTable(entries) {
    var table=node('table','field-table');
    entries.forEach(function(entry) {
      var tr=node('tr');
      tr.appendChild(node('td','',entry[0]));
      tr.appendChild(node('td','',entry[1]));
      table.appendChild(tr);
    });
    return table;
  }
  function fmt(num,decimals) {
    return Number(num).toLocaleString('pt-BR',{maximumFractionDigits:decimals,minimumFractionDigits:decimals});
  }
  function coordPanel(latlng) {
    var box=makeInfoBox('Coordenadas do clique','WGS 84');
    box.appendChild(fieldTable([
      ['Latitude',fmt(latlng.lat,7) + '°'],
      ['Longitude',fmt(latlng.lng,7) + '°']
    ]));
    return box;
  }
  function featurePanel(info) {
    var box=makeInfoBox('Atributos: ' + info.name,'Vetor');
    var entries = Object.entries(info.props||{}).map(function(e) {
      var val=e[1];
      if (val===null || val===undefined || val==='') val='—';
      if (typeof val === 'object') val=JSON.stringify(val);
      return [e[0],val];
    });
    if(entries.length) box.appendChild(fieldTable(entries));
    else box.appendChild(node('div','no-data','Feição sem atributos.'));
    return box;
  }
  function renderRaster(item, reading) {
    var entries;
    if(reading.state==='ok') {
      entries=[
        ['Pixel (coluna, linha)',(reading.coords.col+1)+', '+(reading.coords.row+1)],
        ['RGB',reading.rgba.slice(0,3).join(', ')],
        ['Alpha',String(reading.rgba[3])],
        ['Cor hexadecimal',reading.hex]
      ];
    } else if(reading.state==='outside') entries=[['Localização','Fora da área do raster']];
    else if(reading.state==='nodata') entries=[['Localização','Pixel transparente (sem dado visível)']];
    else entries=[['Falha',reading.message || 'Não foi possível obter o pixel']];
    var box=makeInfoBox(item.name,reading.state==='ok'?'PNG':'Raster');
    var table=fieldTable(entries);
    if(reading.state==='ok') {
      var td=table.querySelectorAll('tr')[3].children[1];
      var swatch=node('i','pixel-color');swatch.style.background=reading.hex;
      td.insertBefore(swatch,td.firstChild);
    }
    box.appendChild(table);
    return box;
  }
  async function identify(latlng,feature) {
    if(!identifyEnabled) return;
    var token=++lastClickToken;
    lastPoint=latlng; lastFeature=feature||null;
    results.replaceChildren();
    // Exibe automaticamente o resultado no painel, mesmo quando a lista de camadas ocupa toda a altura.
    // Rolagem SOMENTE no painel lateral; scrollIntoView faria a página inteira
    // deslocar e poderia ocultar o cabeçalho e a área principal do mapa.
    var sidebarEl=document.getElementById('sidebar');
    var resultHeading=document.querySelector('.sidebar-info-heading');
    var scrollTo=resultHeading.getBoundingClientRect().top - sidebarEl.getBoundingClientRect().top + sidebarEl.scrollTop - 8;
    sidebarEl.scrollTo({top:scrollTo,behavior:'smooth'});
    results.appendChild(coordPanel(latlng));
    if(feature) results.appendChild(featurePanel(feature));
    var wrapper=makeInfoBox('Identificação dos rasters','Consulta de pixels');
    wrapper.appendChild(node('div','raster-status','Lendo as cores dos rasters visíveis…'));
    results.appendChild(wrapper);
    // Consulta apenas rasters visíveis, evitando carregar os demais.
    var rasters=layers.filter(function(x){return x.kind==='raster' && map.hasLayer(x.layer);});
    var resultsRasters=await Promise.all(rasters.map(function(x){return readRaster(x,latlng);}));
    if(token!==lastClickToken) return; // previne dados atrasados sobrescrevendo novo clique
    wrapper.replaceChildren();
    var heading=node('h3','', 'Pixels dos rasters');
    heading.appendChild(node('span','pill',rasters.length+' camadas'));
    wrapper.appendChild(heading);
    resultsRasters.forEach(function(reading,i) {
      var sub=renderRaster(rasters[i],reading);
      sub.style.margin='8px';
      wrapper.appendChild(sub);
    });
    wrapper.appendChild(node('div','small-note','Importante: estes arquivos são imagens PNG RGBA renderizadas no PyQGIS. RGB e hexadecimal representam a cor renderizada, NÃO a cota do MDT/MDS nem a declividade original. Para valores físicos, consulte os GeoTIFFs da entrega.'));
    var hint = document.getElementById('map-hint');
    hint.textContent='Clique novamente para consultar outro local';
    if(window.matchMedia('(max-width: 650px)').matches) showSidebar(true);
  }

  function showEmptyIdentify(enabled) {
    var empty=node('div','empty-identify');
    empty.appendChild(node('span','empty-icon','◎'));
    empty.appendChild(node('strong','',enabled?'Aguardando seleção':'Identificação desativada'));
    empty.appendChild(node('span','',enabled
      ? 'Clique no mapa para consultar os pixels. Clique em um vetor para ver seus atributos.'
      : 'Use o interruptor acima ou o botão do cabeçalho para ativar a consulta.'));
    results.replaceChildren(empty);
  }
  function setIdentifyEnabled(enabled) {
    identifyEnabled=Boolean(enabled);
    // Invalidar leituras assíncronas pendentes antes de alterar o modo.
    lastClickToken++;
    lastPoint=null; lastFeature=null;
    var btn=document.getElementById('btn-identify');
    var label=document.getElementById('identify-button-label');
    var toggle=document.getElementById('identify-enabled');
    var hint=document.getElementById('map-hint');
    toggle.checked=identifyEnabled;
    btn.classList.toggle('is-active',identifyEnabled);
    btn.setAttribute('aria-pressed',String(identifyEnabled));
    btn.setAttribute('aria-label',identifyEnabled?'Desativar identificação no mapa':'Ativar identificação no mapa');
    btn.title=identifyEnabled?'Desativar identificação no mapa':'Ativar identificação no mapa';
    label.textContent=identifyEnabled?'Identificar: ligado':'Identificar: desligado';
    document.getElementById('identify-switch-state').textContent=identifyEnabled?'Ligada':'Desligada';
    document.getElementById('identify-status').textContent=identifyEnabled
      ? 'Ativada: clique em uma feição ou região do mapa para consultar os dados.'
      : 'Desativada: navegue pelo mapa sem abrir as informações.';
    document.getElementById('map').classList.toggle('identify-active',identifyEnabled);
    hint.classList.toggle('is-hidden',!identifyEnabled);
    hint.textContent='Identificação ativada · clique no mapa';
    map.closePopup();
    showEmptyIdentify(identifyEnabled);
  }
  document.getElementById('btn-identify').addEventListener('click',function(){window.JU_PROFILE?.cancel();setIdentifyEnabled(!identifyEnabled);});
  document.getElementById('identify-enabled').addEventListener('change',function(ev){window.JU_PROFILE?.cancel();setIdentifyEnabled(ev.target.checked);});

  function showSidebar(yes) {
    var sidebar=document.getElementById('sidebar');
    var btn=document.getElementById('btn-sidebar');
    sidebar.classList.toggle('is-open',yes);
    btn.setAttribute('aria-expanded',String(yes));
    setTimeout(function(){map.invalidateSize();},260);
  }
  var sidebarButton=document.getElementById('btn-sidebar');
  sidebarButton.addEventListener('click',function() {
    showSidebar(!document.getElementById('sidebar').classList.contains('is-open'));
  });
  document.getElementById('btn-recenter').addEventListener('click',function() {
    map.fitBounds(L.latLngBounds(window.JU_MAP.bounds).pad(0.12));
  });

  function renderLegend(item) {
    var definition=rasterLegends[item.id];
    if(!definition) return node('div','raster-legend-caption','Simbologia do projeto QGIS');
    var legend=node('div','raster-legend');
    legend.setAttribute('aria-label','Legenda de '+item.name);
    if(definition.type==='classes') {
      definition.items.forEach(function(c){var row=node('div','legend-class'); var chip=node('i','pixel-color');chip.style.background=c.color;row.append(chip,node('span','',c.label));legend.append(row);});
    } else if(definition.type==='rgb') {
      var rgb=node('div','rgb-legend');
      ['R','G','B'].forEach(function(channel){
        var chip=node('span','rgb-chip rgb-'+channel.toLowerCase(),channel);
        rgb.appendChild(chip);
      });
      rgb.appendChild(node('span','raster-legend-caption',definition.caption));
      legend.appendChild(rgb);
    } else {
      legend.appendChild(node('div','raster-legend-caption',definition.caption));
      var ramp=node('div','raster-color-ramp');
      ramp.style.background=definition.gradient;
      ramp.setAttribute('role','img');
      ramp.setAttribute('aria-label',definition.low+' até '+definition.high);
      legend.appendChild(ramp);
      var range=node('div','raster-legend-range');
      range.appendChild(node('span','',definition.low));
      range.appendChild(node('span','',definition.high));
      legend.appendChild(range);

    }
    return legend;
  }

  function renderGroup(title, items) {
    // Details independentes: sem atributo name, sem exclusão mútua.
    var section=node('details','layer-section');
    section.open=items.some(function(item){return map.hasLayer(item.layer);});
    var top=node('summary','section-title');
    top.appendChild(node('span','section-name',title));
    top.appendChild(node('span','section-count',items.length));
    var arrow=node('span','section-arrow');arrow.setAttribute('aria-hidden','true');top.appendChild(arrow);
    section.appendChild(top);
    var body=node('div','section-body');section.appendChild(body);
    items.forEach(function(item) {
      var entry=node('div','layer-entry');entry.classList.toggle('is-off',!item.defaultOn);
      var rowWrap=node('div','layer-main');
      var label=node('label','layer-row');
      var cb=node('input');cb.type='checkbox';cb.checked=item.defaultOn;cb.setAttribute('aria-label','Exibir '+item.name);
      var swatch=node('span','layer-swatch' + (item.kind==='raster'?' swatch-raster':item.swatch==='line'?' swatch-line':item.swatch==='border'?' swatch-border':''));
      swatch.style.setProperty('--swatch',item.color);
      label.appendChild(cb);label.appendChild(swatch);label.appendChild(node('span','layer-name',item.name));
      rowWrap.appendChild(label);
      if(item.kind==='vector') {
        var tableButton=node('button','attribute-open','▦');
        tableButton.type='button';
        tableButton.title='Abrir tabela de atributos — '+item.name;
        tableButton.setAttribute('aria-label','Abrir tabela de atributos de '+item.name);
        tableButton.addEventListener('click',function(){openAttributeTable(item);});
        rowWrap.appendChild(tableButton);
      }
      if(item.kind!=='base') {
        var dl=node('button','attribute-open layer-download','↓');dl.type='button';
        dl.title=(item.kind==='raster'?'Baixar GeoTIFF original':'Baixar GeoJSON da camada exibida')+' — '+item.name;dl.setAttribute('aria-label',dl.title);
        dl.addEventListener('click',function(){
          var link=document.createElement('a'), tmp;
          if(item.kind==='raster') {
            if(!item.download){alert('Recursos de download ainda não preparados. Execute preparar_perfil_webgis_ju.py.');return;}
            link.href=item.download.url;link.download=item.download.filename;
          } else {
            tmp=URL.createObjectURL(new Blob([JSON.stringify(item.geojson)],{type:'application/geo+json'}));link.href=tmp;link.download='jardim_universitario_'+item.id+'.geojson';
          }
          document.body.appendChild(link);link.click();link.remove();if(tmp)setTimeout(()=>URL.revokeObjectURL(tmp),2000);
        });rowWrap.appendChild(dl);
      }
      entry.appendChild(rowWrap);
      item.checkbox=cb;
      item.entry=entry;
      var opacity;
      if(item.kind==='raster'){
        var row=node('div','opacity-row');row.classList.toggle('is-disabled',!item.defaultOn);
        row.appendChild(node('span','','Opacidade'));
        opacity=node('input');opacity.type='range';opacity.min='0';opacity.max='100';opacity.step='5';opacity.value='100';opacity.setAttribute('aria-label','Opacidade de '+item.name);
        row.appendChild(opacity);
        var count=node('span','opacity-value','100%');row.appendChild(count);
        opacity.addEventListener('input',function(){item.layer.setOpacity(Number(opacity.value)/100);count.textContent=opacity.value+'%';});
        entry.appendChild(row);
        // A legenda faz parte da própria camada, logo abaixo da opacidade.
        entry.appendChild(renderLegend(item));
      }
      cb.addEventListener('change',function(){
        if(cb.checked){map.addLayer(item.layer);}else{map.removeLayer(item.layer);}
        entry.classList.toggle('is-off',!cb.checked);
        if(opacity) opacity.parentElement.classList.toggle('is-disabled',!cb.checked);
      });
      body.appendChild(entry);
    });
    return section;
  }
  var panel=document.getElementById('layers-panel');
  panel.appendChild(renderGroup('Mapa-base',layers.filter(function(x){return x.kind==='base';})));
  Array.from(new Set(layers.filter(x=>x.kind!=='base').map(x=>x.group))).forEach(function(group){panel.appendChild(renderGroup(group,layers.filter(x=>x.group===group)));});
  var legendNotice=node('p','raster-legend-note','Legendas de visualização: os PNGs não armazenam cotas ou declividades para consulta numérica.');
  panel.appendChild(legendNotice);
  panel.appendChild(node('p','raster-legend-note','Downloads: GeoTIFF original ou GeoJSON da camada exibida (limites IBGE simplificados para a web).'));
  panel.appendChild(node('p','raster-legend-note','APP potencial: buffer de 30 m a partir do eixo interpretado do rio, recortado pela AOI. Não equivale à delimitação legal validada em campo.'));


  // Tabelas de atributos: acesso independente da visibilidade da camada
  // e do estado da ferramenta de identificação por clique.
  var attributeModal=document.getElementById('attribute-modal');
  var attributeSearch=document.getElementById('attribute-search');
  var attributeTitle=document.getElementById('attribute-title');
  var attributeSubtitle=document.getElementById('attribute-subtitle');
  var attributeNote=document.getElementById('attribute-note');
  var attributeSummary=document.getElementById('attribute-summary');
  var attributeHead=document.getElementById('attribute-head');
  var attributeBody=document.getElementById('attribute-body');
  var attributeCount=document.getElementById('attribute-count');
  var attributePage=document.getElementById('attribute-page');
  var tableActiveItem=null;
  var tableRows=[];
  var tableFiltered=[];
  var tableColumns=[];
  var currentPage=1;
  var pageSize=35;
  var tablePreviousFocus=null;

  function featuresOf(item) {
    var array=[];
    item.layer.eachLayer(function(layer){
      if(layer.feature) array.push({feature:layer.feature, leafletLayer:layer});
    });
    return array;
  }
  var fieldTitles={
    id:'ID', id_cp:'ID do CP', E:'E · Leste (m)', N:'N · Norte (m)',
    Z:'Z · referência GNSS (m)', cota_m:'Cota (m)',
    delta_E_m:'Erro Leste (m)', delta_N_m:'Erro Norte (m)', erro_XY_m:'Erro horizontal (m)', erro_XY_cm:'Erro horizontal (cm)', fator:'Fator de ampliação'
  };
  function columnLabel(field) {return fieldTitles[field] || field;}
  function cellText(value,field) {
    if(value===null || value===undefined || value==='')return '—';
    if(typeof value==='number' && Number.isFinite(value)) {
      if(field==='id'||field==='fid')return String(value);
      if(field==='ELEV')return fmt(value,2);
      if(/^ERRO_|_CALC$/.test(field) || field.includes('ERRO_')) {
        return value.toLocaleString('pt-BR',{minimumFractionDigits:4,maximumFractionDigits:8});
      }
      return value.toLocaleString('pt-BR',{maximumFractionDigits:6});
    }
    return String(value);
  }
  function updateAttributeTable() {
    attributeBody.replaceChildren();attributeHead.replaceChildren();
    var tr=node('tr');
    tableColumns.forEach(function(key){
      var th=node('th','',columnLabel(key));th.scope='col';
      th.title=key+(key.endsWith('_CALC')?' · calculado de dados disponíveis':' · campo da exportação do QGIS');
      tr.appendChild(th);
    });
    tr.appendChild(node('th','','Localizar'));
    attributeHead.appendChild(tr);
    var query=attributeSearch.value.trim().toLocaleLowerCase('pt-BR');
    // Ao pesquisar um ID inteiro existente, prioriza esse ponto em vez de
    // encontrar o número incidentalmente em coordenadas ou casas decimais.
    var exactIdMode=/^\d+$/.test(query) && tableRows.some(function(r){return String(r.props.id??r.props.id_cp??r.props.ID??'')===query;});
    tableFiltered=tableRows.filter(function(r){
      if(exactIdMode)return String(r.props.id??r.props.id_cp??r.props.ID??'')===query;
      return !query || tableColumns.some(function(col){
        return String(r.props[col]??'').toLocaleLowerCase('pt-BR').includes(query) || cellText(r.props[col],col).toLocaleLowerCase('pt-BR').includes(query);
      });
    });
    var pages=Math.max(1,Math.ceil(tableFiltered.length/pageSize));
    currentPage=Math.max(1,Math.min(currentPage,pages));
    tableFiltered.slice((currentPage-1)*pageSize,currentPage*pageSize).forEach(function(row){
      var tr=node('tr');
      tableColumns.forEach(function(key){
        var td=node('td','',cellText(row.props[key],key));
        if(key.startsWith('ERRO_'))td.classList.add('error-column');
        if(key.endsWith('_CALC'))td.classList.add('derived-column');
        tr.appendChild(td);
      });
      var action=node('td');
      var jump=node('button','table-map-action','⌖ Ver');jump.type='button';
      jump.title='Localizar esta feição no mapa';
      jump.addEventListener('click',function(){showFeatureOnMap(tableActiveItem,row);});
      action.appendChild(jump);tr.appendChild(action);
      attributeBody.appendChild(tr);
    });
    attributeCount.textContent=tableFiltered.length+' de '+tableRows.length+' registros';
    attributePage.textContent='Página '+currentPage+' de '+pages;
    document.getElementById('attribute-prev').disabled=currentPage<=1;
    document.getElementById('attribute-next').disabled=currentPage>=pages;
  }
  function openAttributeTable(item) {
    tableActiveItem=item;
    tablePreviousFocus=document.activeElement;
    tableRows=featuresOf(item).map(function(entry){return {
      props:Object.assign({},entry.feature.properties||{}),
      leafletLayer:entry.leafletLayer,feature:entry.feature
    };});
    tableColumns=Array.from(new Set(tableRows.flatMap(r=>Object.keys(r.props))));
    attributeTitle.textContent='Tabela de atributos · '+item.name;
    attributeSubtitle.textContent=tableRows.length+' feições · Fonte: vetores do projeto QGIS';
    attributeSearch.value='';currentPage=1;
    attributeNote.textContent='Atributos exportados da camada QGIS. Selecione “Ver” para localizar uma feição.';
    attributeSummary.replaceChildren();
    attributeModal.hidden=false;
    document.body.classList.add('attribute-opened');
    updateAttributeTable();
    document.getElementById('attribute-close').focus();
  }
  function closeAttributeTable() {
    if(attributeModal.hidden)return;
    attributeModal.hidden=true;document.body.classList.remove('attribute-opened');
    if(tablePreviousFocus && tablePreviousFocus.focus)tablePreviousFocus.focus();
  }
  function showFeatureOnMap(item,row){
    if(!map.hasLayer(item.layer)){
      map.addLayer(item.layer);
      if(item.checkbox)item.checkbox.checked=true;
      if(item.entry)item.entry.classList.remove('is-off');
    }
    var l=row.leafletLayer;
    if(l.getLatLng)map.setView(l.getLatLng(),Math.max(19,map.getZoom()),{animate:true});
    else if(l.getBounds && l.getBounds().isValid())map.fitBounds(l.getBounds().pad(0.4),{maxZoom:20,animate:true});
    closeAttributeTable();
  }
  function csvCell(value){
    if(value===null||value===undefined)return '';
    // Campos numéricos permanecem numéricos; para os IDs mantém a ordem original.
    var str=String(value);
    if(typeof value==='string' && /^[=+@\-\t\r]/.test(str))str="'"+str;
    if(/[;"\r\n]/.test(str))str='"'+str.replace(/"/g,'""')+'"';
    return str;
  }
  function exportAttributeCSV(){
    if(!tableActiveItem)return;
    var lines=[tableColumns.map(csvCell).join(';')];
    tableFiltered.forEach(function(r){lines.push(tableColumns.map(function(key){return csvCell(r.props[key]);}).join(';'));});
    var blob=new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8;'});
    var link=document.createElement('a');
    var url=URL.createObjectURL(blob);
    link.href=url;link.download='jardim_universitario_'+tableActiveItem.id+'_atributos.csv';
    document.body.appendChild(link);link.click();link.remove();
    setTimeout(function(){URL.revokeObjectURL(url);},1500);
  }
  document.getElementById('attribute-close').addEventListener('click',closeAttributeTable);
  document.getElementById('attribute-backdrop').addEventListener('click',closeAttributeTable);
  document.getElementById('attribute-prev').addEventListener('click',function(){currentPage--;updateAttributeTable();});
  document.getElementById('attribute-next').addEventListener('click',function(){currentPage++;updateAttributeTable();});
  document.getElementById('attribute-csv').addEventListener('click',exportAttributeCSV);
  attributeSearch.addEventListener('input',function(){currentPage=1;updateAttributeTable();});
  document.addEventListener('keydown',function(ev){if(ev.key==='Escape'&&!attributeModal.hidden)closeAttributeTable();});

  layers.filter(function(x){return x.kind==='vector';}).forEach(function(item) {
    item.layer.eachLayer(function(featureLayer) {
      // O popup sem nome dos campos, herdado do qgis2web, abre independente
      // do nosso botão. O painel de identificação substitui esse popup.
      if(featureLayer.unbindPopup) featureLayer.unbindPopup();
      featureLayer.on('click',function(ev) {
        if(!identifyEnabled) return;
        if(ev.originalEvent) L.DomEvent.stopPropagation(ev.originalEvent);
        identify(ev.latlng, {name:item.name,props:featureLayer.feature ? featureLayer.feature.properties : {}});
      });
    });
  });
  map.on('click',function(ev){if(identifyEnabled) identify(ev.latlng,null);});
  window.JU_MAP.setIdentifyEnabled=setIdentifyEnabled;
  window.JU_MAP.setLayerVisible=function(id,visible){var item=byId[id];if(item&&item.checkbox){item.checkbox.checked=Boolean(visible);item.checkbox.dispatchEvent(new Event('change'));}};
  // Usa o estado efetivo do Leaflet (inclusive camadas dentro de grupos fechados).
  window.JU_MAP.captureLayerVisibility=function(){return layers.map(function(item){return {id:item.id,visible:map.hasLayer(item.layer)};});};
  window.JU_MAP.restoreLayerVisibility=function(snapshot){
    snapshot.forEach(function(saved){var item=byId[saved.id];if(item&&(map.hasLayer(item.layer)!==saved.visible||item.checkbox.checked!==saved.visible))window.JU_MAP.setLayerVisible(saved.id,saved.visible);});
  };
  setIdentifyEnabled(false);
  L.control.scale({imperial:false,metric:true,position:'bottomleft'}).addTo(map);

  // Extensão padrão de identificação apropriada para a área do levantamento.
  map.whenReady(function(){map.invalidateSize();});
})();
