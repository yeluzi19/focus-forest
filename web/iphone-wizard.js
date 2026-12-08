window.openIphoneWizard=function({url,expiresAt,modal,copy,toast}){
  const $=s=>document.querySelector(s);let step=0;
  function render(){
    const pages=[
      '<h3>① 复制你的查询地址</h3><p>只需填写这一个专用地址。不用输入账号密码，不用填写请求头。</p><input id="iphone-url" readonly aria-label="iPhone专用查询地址"><button class="primary" id="iphone-copy">复制查询地址</button><button class="text-button" id="iphone-test">测试地址连接</button><p>此地址已暂存在当前页面，关闭向导或刷新后可继续使用。不要分享给其他人。</p>',
      '<h3>② 选择要劝返的娱乐 App</h3><p>打开系统「快捷指令」→「自动化」→ 新建 →「App」。选择娱乐 App，触发条件选「打开时」；系统提供「立即运行」时选择它。</p><p>不要选择 Safari、快捷指令或同频森林，避免重复跳转。</p><a class="outline wizard-open" href="shortcuts://">打开快捷指令</a><p>若按钮没有反应，请手动切换到快捷指令。应用选择和授权需你在手机确认。</p>',
      '<h3>③ 添加这三个动作</h3><ol class="wizard-actions"><li><b>获取 URL 内容</b><p>URL 填入专用地址，方法保留 GET。</p><input id="wizard-query-url" readonly aria-label="查询地址"><button data-copy="query">复制查询地址</button></li><li><b>如果</b><p>判断「URL 内容」等于文本 <strong>1</strong>。没有专注时返回0，不执行跳转。</p></li><li><b>打开 URL</b><p>放在「如果」里面，填入森林网址。系统自动增加URL动作时保留即可。</p><input id="wizard-forest-url" readonly aria-label="森林网址"><button data-copy="forest">复制森林网址</button></li></ol><p>保留「结束如果」，「否则」留空。系统版本不同，名称可能略有差异。</p>',
      '<h3>④ 保存并测试</h3><p>先回森林开始1分钟专注，再打开刚选择的娱乐 App，确认会跳回森林。完成或放弃后再试一次，应不再跳转。</p><button class="primary" id="iphone-test">检查当前专注状态</button><p>这里的检查只验证接口，不代表手机自动化已经安装或执行成功。首次按系统提示允许联网和打开网站。</p><p>若不跳转，请在快捷指令里手动运行一次，检查联网授权、查询地址及「如果」条件。</p>'
    ];
    modal('iPhone 简配向导',`<div class="wizard-progress" role="status">${step+1} / 4 · ${['准备连接','选择应用','添加动作','真机验收'][step]}</div>${pages[step]}<p id="iphone-check-result" role="status" aria-live="polite"></p><div class="wizard-navigation"><button class="outline" id="wizard-prev" ${step===0?'disabled':''}>上一步</button><button class="primary" id="wizard-next">${step===3?'完成查看':'下一步'}</button></div><p class="subtle">查询地址有效至 ${new Date(expiresAt).toLocaleDateString('zh-CN')}。暂未提供可直接安装的签名模板，仍需手动添加动作。</p>`);
    if($('#iphone-url'))$('#iphone-url').value=url;
    if($('#wizard-query-url'))$('#wizard-query-url').value=url;
    if($('#wizard-forest-url'))$('#wizard-forest-url').value=location.origin+'/';
    if($('#iphone-copy'))$('#iphone-copy').onclick=()=>void copy(url,$('#iphone-url'),'已复制查询地址，切到快捷指令粘贴。');
    document.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>void copy(b.dataset.copy==='query'?url:location.origin+'/',b.dataset.copy==='query'?$('#wizard-query-url'):$('#wizard-forest-url'),'已复制。'));
    $('#wizard-prev').onclick=()=>{if(step>0){step--;render();}};
    $('#wizard-next').onclick=()=>{if(step<3){step++;render();}else{$('#modal-close').click();toast('请完成手机上的自动化测试，网页不能代替确认。');}};
    if($('#iphone-test'))$('#iphone-test').onclick=async()=>{
      const result=$('#iphone-check-result'),button=$('#iphone-test');button.disabled=true;result.textContent='正在检查查询地址…';
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
      try{const response=await fetch(url,{cache:'no-store',credentials:'omit',signal:controller.signal});const value=(await response.text()).trim();if(!response.ok||!['0','1'].includes(value))throw Error('查询地址已失效或返回异常，请重新生成后更新自动化。');result.textContent=value==='1'?'连接成功：正在专注。现在请打开已选择的娱乐 App 验证跳转。':'连接成功：当前没有专注。开始种树后再验证跳转。';}
      catch(e){result.textContent=e.name==='AbortError'?'连接超时，请检查网络后重试。':e.message||'连接失败，请检查网络。';}
      finally{clearTimeout(timer);button.disabled=false;}
    };
  }
  render();
};
