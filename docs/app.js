let opener;
const dialog=document.querySelector('#map-dialog');
document.querySelectorAll('[data-map-info]').forEach(button=>button.addEventListener('click',()=>{opener=button;dialog.showModal();dialog.querySelector('.close').focus()}));
dialog?.querySelector('.close').addEventListener('click',()=>dialog.close());
dialog?.addEventListener('close',()=>opener?.focus());
