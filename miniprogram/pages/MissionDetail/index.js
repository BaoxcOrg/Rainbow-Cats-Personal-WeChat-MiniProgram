Page({
  // 保存任务的 _id 和详细信息
  data: {
    _id: '',
    mission: null,
    dateStr: '',
    timeStr: '',
    creditPercent: 0,
    from: '',
    to: '',
    currentOpenid: '',
    statusText: '',
    actionText: '',
    canAct: false,
    maxCredit: getApp().globalData.maxCredit,
    list: getApp().globalData.collectionMissionList,
  },

  onLoad(options) {
    // 保存上一页传来的 _id 字段，用于查询任务
    if (options.id !== undefined) {
      this.setData({
        _id: options.id
      })
    }
  },
  
  getDate(dateStr){
    const milliseconds = Date.parse(dateStr)
    const date = new Date()
    date.setTime(milliseconds)
    return date
  },

  async ensureCurrentOpenId() {
    if (this.data.currentOpenid) {
      return this.data.currentOpenid
    }

    const res = await wx.cloud.callFunction({name: 'getOpenId'})
    this.setData({
      currentOpenid: res.result
    })
    return res.result
  },

  normalizeMission(mission) {
    const status = mission.available === false ? 'done' : (mission.status || 'open')
    const statusText = status === 'pending' ? '待确认' : status === 'done' ? '已完成' : '待申请'
    return {
      ...mission,
      status,
      statusText,
      applicantText: mission.applicantOpenid === getApp().globalData._openidA
        ? getApp().globalData.userA
        : mission.applicantOpenid === getApp().globalData._openidB
          ? getApp().globalData.userB
          : '',
    }
  },

  async refreshMission() {
    await this.ensureCurrentOpenId()

    if (this.data._id.length === 0) {
      return
    }

    const data = await wx.cloud.callFunction({name: 'getElementById', data: this.data})
    if (!data.result.data.length) {
      return
    }
    const mission = this.normalizeMission(data.result.data[0])
    let from = ''
    let to = ''
    let actionText = '任务已完成'
    let canAct = false

    if (mission._openid === getApp().globalData._openidA) {
      from = getApp().globalData.userA
      to = getApp().globalData.userB
    }else if(mission._openid === getApp().globalData._openidB){
      from = getApp().globalData.userB
      to = getApp().globalData.userA
    }

    if (mission.status === 'open') {
      if (mission._openid === this.data.currentOpenid) {
        actionText = '等待对方申请'
      } else {
        actionText = '申请完成'
        canAct = true
      }
    } else if (mission.status === 'pending') {
      if (mission._openid === this.data.currentOpenid) {
        actionText = '确认完成'
        canAct = true
      } else {
        actionText = '等待对方确认'
      }
    }

    this.setData({
      mission,
      dateStr: this.getDate(mission.date).toDateString(),
      timeStr: this.getDate(mission.date).toTimeString(),
      creditPercent: (mission.credit / getApp().globalData.maxCredit) * 100,
      from,
      to,
      statusText: mission.statusText,
      actionText,
      canAct,
    })
  },

  // 根据 _id 值查询并显示任务
  async onShow() {
    await this.refreshMission()
  },

  async handleMissionAction() {
    await this.refreshMission()

    if (!this.data.mission || !this.data.canAct) {
      return
    }

    if (this.data.mission.status === 'open') {
      await this.applyMission()
      return
    }

    if (this.data.mission.status === 'pending') {
      await this.confirmMission()
    }
  },

  async applyMission() {
    if (!this.missionActionLocks) {
      this.missionActionLocks = new Set()
    }
    const lockKey = `apply:${this.data._id}`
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
          _id: this.data._id,
          list: this.data.list,
        }
      })

      if (res.result && res.result.ok) {
        wx.showToast({
          title: '已申请完成',
          icon: 'success',
          duration: 2000
        })
        await this.refreshMission()
      } else if (res.result && res.result.reason === 'already_pending') {
        wx.showToast({
          title: '任务已在申请中',
          icon: 'none',
          duration: 2000
        })
        await this.refreshMission()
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

  async confirmMission() {
    if (!this.missionActionLocks) {
      this.missionActionLocks = new Set()
    }
    const lockKey = `confirm:${this.data._id}`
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
          _id: this.data._id,
          list: this.data.list,
          userList: getApp().globalData.collectionUserList,
        }
      })

      if (res.result && res.result.ok) {
        wx.showToast({
          title: '任务已确认完成',
          icon: 'success',
          duration: 2000
        })
        await this.refreshMission()
      } else if (res.result && res.result.reason === 'not_pending') {
        wx.showToast({
          title: '请先等待申请',
          icon: 'error',
          duration: 2000
        })
      } else if (res.result && res.result.reason === 'not_owner') {
        wx.showToast({
          title: '只能由发布者确认',
          icon: 'error',
          duration: 2000
        })
      } else if (res.result && res.result.reason === 'already_completed') {
        wx.showToast({
          title: '任务已经完成',
          icon: 'error',
          duration: 2000
        })
        await this.refreshMission()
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
