// 云函数入口文件
const cloud = require('wx-server-sdk')

cloud.init({ // 初始化云开发环境
  env: cloud.DYNAMIC_CURRENT_ENV // 当前环境的常量
})
const db = cloud.database()

// 云函数入口函数
exports.main = async (context) => {
  const itemId = context._id
  const itemList = context.list
  const userList = context.userList
  const storageList = context.storageList

  if (!itemId || !itemList || !userList || !storageList) {
    return {
      ok: false,
      reason: 'missing_params'
    }
  }

  const currentOpenid = cloud.getWXContext().OPENID

  const itemRes = await db.collection(itemList).doc(itemId).get()
  if (!itemRes.data) {
    return {
      ok: false,
      reason: 'item_not_found'
    }
  }

  const itemCredit = Number(itemRes.data.credit)
  const purchaseMode = itemRes.data.purchaseMode || 'other_only'
  if (!Number.isFinite(itemCredit)) {
    return {
      ok: false,
      reason: 'invalid_price'
    }
  }

  if (purchaseMode !== 'shared' && itemRes.data._openid === currentOpenid) {
    return {
      ok: false,
      reason: 'self_item'
    }
  }

  const buyerRes = await db.collection(userList).where({
    _openid: currentOpenid
  }).get()

  if (!buyerRes.data.length) {
    return {
      ok: false,
      reason: 'user_not_found'
    }
  }

  const buyerUserId = buyerRes.data[0]._id
  const transaction = await db.startTransaction()

  try {
    const itemDoc = transaction.collection(itemList).doc(itemId)
    const latestItemRes = await itemDoc.get()

    if (!latestItemRes.data) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'item_not_found'
      }
    }

    const latestPurchaseMode = latestItemRes.data.purchaseMode || 'other_only'
    if (latestPurchaseMode !== 'shared' && latestItemRes.data._openid === currentOpenid) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'self_item'
      }
    }

    if (latestItemRes.data.available !== true) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'already_bought'
      }
    }

    const latestItemCredit = Number(latestItemRes.data.credit)
    if (!Number.isFinite(latestItemCredit)) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'invalid_price'
      }
    }

    const buyerDoc = transaction.collection(userList).doc(buyerUserId)
    const buyerDocRes = await buyerDoc.get()
    if (!buyerDocRes.data) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'user_not_found'
      }
    }

    const buyerCredit = Number(buyerDocRes.data.credit)
    if (!Number.isFinite(buyerCredit) || buyerCredit < latestItemCredit) {
      await transaction.rollback()
      return {
        ok: false,
        reason: 'insufficient_credit'
      }
    }

    await itemDoc.update({
      data: {
        available: false
      }
    })

    await buyerDoc.update({
      data: {
        credit: db.command.inc(-latestItemCredit)
      }
    })

    await transaction.collection(storageList).add({
      data: {
        _openid: currentOpenid,
        date: db.serverDate(),
        credit: latestItemCredit,
        title: latestItemRes.data.title,
        desc: latestItemRes.data.desc,
        available: true,
        star: false
      }
    })

    await transaction.commit()

    return {
      ok: true,
      remainingCredit: buyerCredit - latestItemCredit
    }
  } catch (error) {
    try {
      await transaction.rollback()
    } catch (rollbackError) {
      // ignore rollback failures
    }

    const latestItemRes = await db.collection(itemList).doc(itemId).get()
    if (latestItemRes.data && latestItemRes.data.available === false) {
      return {
        ok: false,
        reason: 'already_bought'
      }
    }

    return {
      ok: false,
      reason: 'transaction_failed',
      message: error.message
    }
  }
}
