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

  const missionOwnerOpenid = missionRes.data._openid
  if (missionOwnerOpenid === currentOpenid) {
    return {
      ok: false,
      reason: 'self_mission'
    }
  }

  const userRes = await db.collection(userList).where({
    _openid: missionOwnerOpenid
  }).get()

  if (!userRes.data.length) {
    return {
      ok: false,
      reason: 'user_not_found'
    }
  }

  const targetUserId = userRes.data[0]._id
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

    if (latestMissionRes.data._openid === currentOpenid) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'self_mission'
      }
    }

    if (latestMissionRes.data.available !== true) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'already_completed'
      }
    }

    const latestMissionCredit = Number(latestMissionRes.data.credit)
    if (!Number.isFinite(latestMissionCredit)) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'invalid_reward'
      }
    }

    await missionDoc.update({
      data: {
        available: false
      }
    })

    await transaction.collection(userList).doc(targetUserId).update({
      data: {
        credit: db.command.inc(latestMissionCredit)
      }
    })

    await transaction.commit()

    return {
      ok: true,
      reward: latestMissionCredit
    }
  } catch (error) {
    try {
      await transaction.rollback()
    } catch (rollbackError) {
      // ignore rollback failures
    }

    const latestMissionRes = await db.collection(missionList).doc(missionId).get()
    if (latestMissionRes.data && latestMissionRes.data.available === false) {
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
