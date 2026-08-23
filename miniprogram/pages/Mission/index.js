Page({
  data: {
    screenWidth: 1000,
    screenHeight: 1000,

    search: "",
    currentOpenid: "",

    allMissions: [],
    unfinishedMissions: [],
    finishedMissions: [],

    _openidA : getApp().globalData._openidA,
    _openidB : getApp().globalData._openidB,

    slideButtons: [
      {extClass: 'markBtn', text: '处理', src: "Images/icon_mark.svg"},
      {extClass: 'starBtn', text: '星标', src: "Images/icon_star.svg"},
      {extClass: 'removeBtn', text: '删除', src: 'Images/icon_del.svg'}
    ],
  },

  //页面加载时运行
  async onShow(){
    await this.ensureCurrentOpenId()
    await wx.cloud.callFunction({name: 'getList', data: {list: getApp().globalData.collectionMissionList}}).then(data => {
      this.setData({allMissions: data.result.data.map(item => this.normalizeMission(item))})
      this.filterMission()
      this.getScreenSize()
    })
  },

  async ensureCurrentOpenId() {
    if (this.data.currentOpenid) {
      return this.data.currentOpenid
    }

    const res = await wx.cloud.callFunction({name: 'getOpenId'})
    this.setData({currentOpenid: res.result})
    return res.result
  },

  normalizeMission(item) {
    const status = item.available === false ? 'done' : (item.status || 'open')
    const statusText = status === 'pending' ? '待确认' : status === 'done' ? '已完成' : '待申请'
    return {
      ...item,
      status,
      statusText,
    }
  },

  //获取页面大小
  async getScreenSize(){
    wx.getSystemInfo({
      success: (res) => {
        this.setData({
          screenWidth: res.windowWidth,
          screenHeight: res.windowHeight
        })
      }
    })
  },

  //转到任务详情
  async toDetailPage(element, isUpper) {
    const missionIndex = element.currentTarget.dataset.index
    const mission = isUpper ? this.data.unfinishedMissions[missionIndex] : this.data.finishedMissions[missionIndex]
    wx.navigateTo({url: '../MissionDetail/index?id=' + mission._id})
  },
  //转到任务详情[上]
  async toDetailPageUpper(element) {
    this.toDetailPage(element, true)
  },  
  //转到任务详情[下]
  async toDetailPageLower(element) {
    this.toDetailPage(element, false)
  },
  //转到添加任务
  async toAddPage() {
    wx.navigateTo({url: '../MissionAdd/index'})
  },

  //设置搜索
  onSearch(element){
    this.setData({
      search: element.detail.value
    })

    this.filterMission()
  },

  //将任务划分为：完成，未完成
  filterMission(){
    let missionList = []
    if(this.data.search != ""){
      for(let i in this.data.allMissions){
        if(this.data.allMissions[i].title.match(this.data.search) != null){
          missionList.push(this.data.allMissions[i])
        }
      }
    }else{
      missionList = this.data.allMissions
    }

    this.setData({
      unfinishedMissions: missionList.filter(item => item.available === true),
      finishedMissions: missionList.filter(item => item.available === false),
    })
  },

  //响应左划按钮事件[上]
  async slideButtonTapUpper(element) {
    this.slideButtonTap(element, true)
  },

  //响应左划按钮事件[下]
  async slideButtonTapLower(element) {
    this.slideButtonTap(element, false)
  },

  //响应左划按钮事件逻辑
  async slideButtonTap(element, isUpper){
    //得到UI序号
    const {index} = element.detail

    //根据序号获得任务
    const missionIndex = element.currentTarget.dataset.index
    const mission = isUpper === true ? this.data.unfinishedMissions[missionIndex] : this.data.finishedMissions[missionIndex]

    //处理任务状态点击事件
    if (index === 0) {
      if(isUpper) {
        await this.finishMission(element)
      }else{
        wx.showToast({
          title: '任务已经完成',
          icon: 'error',
          duration: 2000
        })
      }
      return
    }

    if(mission._openid === this.data.currentOpenid){
      //处理星标按钮点击事件
      if (index === 1) {
        wx.cloud.callFunction({name: 'editStar', data: {_id: mission._id, list: getApp().globalData.collectionMissionList, value: !mission.star}})
        //更新本地数据
        mission.star = !mission.star
      }

      //处理删除按钮点击事件
      else if (index === 2) {
        wx.cloud.callFunction({name: 'deleteElement', data: {_id: mission._id, list: getApp().globalData.collectionMissionList}})
        //更新本地数据
        if(isUpper) this.data.unfinishedMissions.splice(missionIndex, 1) 
        else this.data.finishedMissions.splice(missionIndex, 1) 
        //如果删除完所有事项，刷新数据，让页面显示无事项图片
        if (this.data.unfinishedMissions.length === 0 && this.data.finishedMissions.length === 0) {
          this.setData({
            allMissions: [],
            unfinishedMissions: [],
            finishedMissions: []
          })
        }
      }

      //触发显示更新
      this.setData({finishedMissions: this.data.finishedMissions, unfinishedMissions: this.data.unfinishedMissions})

    //如果编辑的不是自己的任务，显示提醒
    }else{
      wx.showToast({
        title: '只能编辑自己的任务',
        icon: 'error',
        duration: 2000
      })
    }
  },

  //完成任务
  async finishMission(element) {
    //根据序号获得触发切换事件的待办
    const missionIndex = element.currentTarget.dataset.index
    const mission = this.data.unfinishedMissions[missionIndex]

    if (!mission) {
      return
    }

    await this.ensureCurrentOpenId()
    const latestRes = await wx.cloud.callFunction({
      name: 'getElementById',
      data: {
        list: getApp().globalData.collectionMissionList,
        _id: mission._id,
      }
    })
    if (!latestRes.result.data.length) {
      wx.showToast({
        title: '任务不存在',
        icon: 'error',
        duration: 2000
      })
      return
    }
    const latestMission = this.normalizeMission(latestRes.result.data[0])
    const missionStatus = latestMission.status

    if (missionStatus === 'done') {
      wx.showToast({
        title: '任务已经完成',
        icon: 'error',
        duration: 2000
      })
      return
    }

    if (missionStatus === 'pending') {
      if (latestMission._openid === this.data.currentOpenid) {
        await this.confirmMission(latestMission)
      } else if (latestMission.applicantOpenid === this.data.currentOpenid) {
        wx.showToast({
          title: '已申请，等待对方确认',
          icon: 'none',
          duration: 2000
        })
      } else {
        wx.showToast({
          title: '等待对方确认',
          icon: 'none',
          duration: 2000
        })
      }
      return
    }

    if (latestMission._openid === this.data.currentOpenid) {
      wx.showToast({
        title: '不能申请自己的任务',
        icon: 'error',
        duration: 2000
      })
      return
    }

    await this.applyMission(latestMission)
  },

  async applyMission(mission) {
    if (!this.missionActionLocks) {
      this.missionActionLocks = new Set()
    }
    const lockKey = `apply:${mission._id}`
    if (this.missionActionLocks.has(lockKey)) {
      return
    }
    this.missionActionLocks.add(lockKey)
    wx.showLoading({
      title: '申请中',
      mask: true
    })

    try {
      const res = await wx.cloud.callFunction({
        name: 'applyMission',
        data: {
          _id: mission._id,
          list: getApp().globalData.collectionMissionList,
        }
      })

      if (res.result && res.result.ok) {
        mission.status = 'pending'
        mission.statusText = '待确认'
        mission.applicantOpenid = this.data.currentOpenid
        this.filterMission()
        wx.showToast({
          title: '已申请完成',
          icon: 'success',
          duration: 2000
        })
      } else if (res.result && res.result.reason === 'already_pending') {
        mission.status = 'pending'
        mission.statusText = '待确认'
        this.filterMission()
        wx.showToast({
          title: '任务已在申请中',
          icon: 'none',
          duration: 2000
        })
      } else if (res.result && res.result.reason === 'self_mission') {
        wx.showToast({
          title: '不能申请自己的任务',
          icon: 'error',
          duration: 2000
        })
      } else {
        wx.showToast({
          title: '申请失败',
          icon: 'error',
          duration: 2000
        })
      }
    } catch (error) {
      wx.showToast({
        title: '申请失败',
        icon: 'error',
        duration: 2000
      })
    } finally {
      this.missionActionLocks.delete(lockKey)
      wx.hideLoading()
    }
  },

  async confirmMission(mission) {
    if (!this.missionActionLocks) {
      this.missionActionLocks = new Set()
    }
    const lockKey = `confirm:${mission._id}`
    if (this.missionActionLocks.has(lockKey)) {
      return
    }
    this.missionActionLocks.add(lockKey)
    wx.showLoading({
      title: '确认中',
      mask: true
    })

    try {
      const res = await wx.cloud.callFunction({
        name: 'completeMission',
        data: {
          _id: mission._id,
          list: getApp().globalData.collectionMissionList,
          userList: getApp().globalData.collectionUserList,
        }
      })

      if (res.result && res.result.ok) {
        mission.available = false
        mission.status = 'done'
        mission.statusText = '已完成'
        this.filterMission()
        wx.showToast({
          title: '任务已确认完成',
          icon: 'success',
          duration: 2000
        })
      } else if (res.result && res.result.reason === 'already_completed') {
        mission.available = false
        mission.status = 'done'
        mission.statusText = '已完成'
        this.filterMission()
        wx.showToast({
          title: '任务已经完成',
          icon: 'error',
          duration: 2000
        })
      } else if (res.result && res.result.reason === 'not_owner') {
        wx.showToast({
          title: '只能由发布者确认',
          icon: 'error',
          duration: 2000
        })
      } else if (res.result && res.result.reason === 'not_pending') {
        wx.showToast({
          title: '请先等待申请',
          icon: 'error',
          duration: 2000
        })
      } else {
        wx.showToast({
          title: '确认失败',
          icon: 'error',
          duration: 2000
        })
      }
    } catch (error) {
      wx.showToast({
        title: '确认失败',
        icon: 'error',
        duration: 2000
      })
    } finally {
      this.missionActionLocks.delete(lockKey)
      wx.hideLoading()
    }
  },
})
