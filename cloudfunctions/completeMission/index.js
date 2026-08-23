// 云函数入口文件
const cloud = require('wx-server-sdk')

cloud.init({ // 初始化云开发环境
  env: cloud.DYNAMIC_CURRENT_ENV // 当前环境的常量
})
const db = cloud.database()

// 云函数入口函数
exports.main = async (context) => {
  const missionId = context._id
  const missionList = context.list
  const userList = context.userList

  if (!missionId || !missionList || !userList) {
    return {
      ok: false,
      reason: 'missing_params'
    }
  }

  const currentOpenid = cloud.getWXContext().OPENID
  const missionRes = await db.collection(missionList).doc(missionId).get()
  if (!missionRes.data) {
    return {
      ok: false,
      reason: 'mission_not_found'
    }
  }

  if (missionRes.data._openid !== currentOpenid) {
    return {
      ok: false,
      reason: 'not_owner'
    }
  }

  const transaction = await db.startTransaction()

  try {
    const missionDoc = transaction.collection(missionList).doc(missionId)
    const latestMissionRes = await missionDoc.get()

    if (!latestMissionRes.data) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'mission_not_found'
      }
    }

    const missionStatus = latestMissionRes.data.status || (latestMissionRes.data.available === false ? 'done' : 'open')
    if (missionStatus === 'done' || latestMissionRes.data.available === false) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'already_completed'
      }
    }

    if (missionStatus !== 'pending') {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'not_pending'
      }
    }

    const applicantOpenid = latestMissionRes.data.applicantOpenid
    if (!applicantOpenid) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'invalid_state'
      }
    }

    const missionCredit = Number(latestMissionRes.data.credit)
    if (!Number.isFinite(missionCredit)) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'invalid_reward'
      }
    }

    const applicantRes = await db.collection(userList).where({
      _openid: applicantOpenid
    }).get()

    if (!applicantRes.data.length) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'user_not_found'
      }
    }

    const applicantUserId = applicantRes.data[0]._id

    await missionDoc.update({
      data: {
        available: false,
        status: 'done',
        confirmedOpenid: currentOpenid,
        confirmedAt: db.serverDate()
      }
    })

    await transaction.collection(userList).doc(applicantUserId).update({
      data: {
        credit: db.command.inc(missionCredit)
      }
    })

    await transaction.commit()

    return {
      ok: true,
      reward: missionCredit,
      applicantOpenid
    }
  } catch (error) {
    try {
      await transaction.rollback()
    } catch (rollbackError) {
      // ignore rollback failures
    }

    const latestMissionRes = await db.collection(missionList).doc(missionId).get()
    const missionStatus = latestMissionRes.data ? (latestMissionRes.data.status || (latestMissionRes.data.available === false ? 'done' : 'open')) : ''
    if (missionStatus === 'done' || (latestMissionRes.data && latestMissionRes.data.available === false)) {
      return {
        ok: false,
        reason: 'already_completed'
      }
    }

    return {
      ok: false,
      reason: 'transaction_failed',
      message: error.message
    }
  }
}
