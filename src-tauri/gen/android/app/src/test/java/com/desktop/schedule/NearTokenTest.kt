package com.desktop.schedule

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NearTokenTest {
    @Test
    fun parsesEightHexChars() {
        val bytes = parseNearToken("ab12cd34")
        assertEquals(4, bytes?.size)
        assertEquals(0xab.toByte(), bytes!![0])
        assertEquals(0x12.toByte(), bytes[1])
        assertEquals(0xcd.toByte(), bytes[2])
        assertEquals(0x34.toByte(), bytes[3])
        assertEquals(0xab.toByte(), parseNearToken("AB12CD34")!![0])
    }

    @Test
    fun rejectsTheInviteCodeItself() {
        assertNull(parseNearToken("AB12CD"))
        assertNull(parseNearToken(""))
        assertNull(parseNearToken("ab12cd3"))
        assertNull(parseNearToken("ab12cd3g"))
        assertNull(parseNearToken("ab12cd345"))
    }
}
