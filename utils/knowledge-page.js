const auth = require('./auth')
const knowledge = require('./knowledge')
const groups = {article:'COMPANY',doc:'DOCS',video:'VIDEOS'}
const cleared = {items:[],record:null,favItem:null,industries:[],indIndex:0,subIndex:0,message:'',failed:false}

module.exports = function knowledgePage(view) {
  return {
    data:{...cleared,lock:null,type:'video'},
    onLoad(q) {
      this.id=q.id
      this.selection={industryId:q.industryId,subId:q.subId}
      this.setData({type:q.type==='doc'?'doc':'video'})
    },
    async onShow() {
      const request=this.request={}
      const lock=auth.lockFor('certified')
      this.library=null
      this.setData({...cleared,lock,message:lock?'':'正在加载资料…'})
      if(lock) return
      try {
        const data=await knowledge.load(wx.cloud)
        if(request!==this.request || !auth.can('certified')) return
        if(view==='company') {
          const items=data.COMPANY.map(({id,title,cover,summary})=>({id,title,cover,summary}))
          this.setData({items,message:items.length?'':'暂无公司介绍'})
        } else if(view==='list') {
          this.library=data
          this.showList()
        } else {
          const record=data[groups[view]].find(x=>x.id===this.id)
          if(!record) return this.setData({message:'该资料已下架或暂不可见'})
          const page='kb-'+view
          const video=view==='video' || (!record.picture && record.ext==='mp4')
          const favItem={type:video?'video':'doc',id:record.id,title:record.title,sub:'专属知识库 > '+record.kind,
            url:'/pages/'+page+'/'+page+'?id='+record.id}
          this.setData({record,video,favItem,message:''})
        }
      } catch (_) {
        if(request===this.request) this.setData({message:'资料加载失败',failed:true})
      }
    },
    onHide() {
      this.request=null
      this.library=null
      this.setData(cleared)
    },
    onUnload() { this.request=null },
    retry() { return this.onShow() },
    selectCategory(q) { this.selection={industryId:q.industryId,subId:q.category?.id} },
    onNav(e) {
      const ind=this.data.industries[e.detail.indIndex]
      if(!ind || !this.library) return
      this.selection={industryId:ind.id,subId:ind.subs[e.detail.subIndex].id}
      this.showList()
    },
    showList() {
      const {industries,ind,sub,industryId,subId,items}=knowledge.list(this.library,this.data.type,this.selection)
      this.selection={industryId,subId}
      this.setData({industries,indIndex:ind,subIndex:sub,
        items:items.map(({id,title,cover,kind,allSubs})=>({id,title,cover,kind,allSubs})),
        message:items.length?'':this.data.type==='doc'?'暂无培训文档':'暂无培训视频'})
    },
    open(e) {
      if(!auth.can('certified')) return
      const page='kb-'+(view==='company'?'article':this.data.type)
      wx.navigateTo({url:'/pages/'+page+'/'+page+'?id='+e.currentTarget.dataset.id})
    },
    openFile() {
      const record=this.data.record
      if(!record?.file || !auth.can('certified') || this.downloading) return
      if(record.picture || ['jpg','png','jpeg','webp'].includes(record.ext)) return wx.previewImage({urls:[record.file]})
      this.downloading=true
      const request=this.request
      const fail=()=>wx.showToast({title:'文件打开失败，请刷新后重试',icon:'none'})
      wx.showLoading({title:'正在打开',mask:true})
      wx.downloadFile({url:record.file,
        success:res=>{
          if(this.request!==request || !auth.can('certified')) return
          if(res.statusCode!==200) return fail()
          wx.openDocument({filePath:res.tempFilePath,fileType:record.ext||'pdf',showMenu:true,fail})
        },fail,complete:()=>{this.downloading=false;wx.hideLoading()}})
    },
    onShareAppMessage() {
      const item=this.data.favItem
      return item?{title:item.title,path:item.url}:{title:'专属知识库',path:'/pages/kb/kb'}
    }
  }
}
