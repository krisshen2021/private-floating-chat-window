/**
 * Chat History Codec Module
 * 
 * Provides encoding and decoding functionality for chat history data.
 * This module handles special characters and ensures data integrity
 * when storing/retrieving chat history through slash commands.
 * 
 * @author Private Chat Extension
 * @version 1.0.0
 */

/**
 * Encode chat history for safe storage
 * Uses Base64 encoding to avoid conflicts with special characters
 * 
 * @param {Array} chatHistory - Array of message objects
 * @returns {string} Base64 encoded string
 */
function encodeChatHistory(chatHistory) {
    try {
        if (!Array.isArray(chatHistory)) {
            console.warn('Chat History Codec: Input is not an array, converting...');
            chatHistory = [];
        }

        const jsonString = JSON.stringify(chatHistory);
        // Use btoa with UTF-8 support
        const encoded = btoa(unescape(encodeURIComponent(jsonString)));
        console.log(`Chat History Codec: Encoded ${chatHistory.length} messages to ${encoded.length} characters`);
        return encoded;
    } catch (error) {
        console.error('Chat History Codec: Encoding failed:', error);
        return btoa('[]'); // Return empty array as fallback
    }
}

/**
 * Decode chat history from storage
 * Handles both encoded (Base64) and legacy (plain JSON) formats
 * 
 * @param {string} encodedData - Base64 encoded or plain JSON string
 * @returns {Array} Array of message objects
 */
function decodeChatHistory(encodedData) {
    try {
        if (!encodedData || typeof encodedData !== 'string') {
            console.log('Chat History Codec: No data to decode');
            return [];
        }

        // Trim whitespace
        encodedData = encodedData.trim();
        
        // Check if data looks like Base64 (no JSON characters at start)
        const isBase64 = !encodedData.startsWith('[') && !encodedData.startsWith('{');
        
        let jsonString;
        if (isBase64) {
            try {
                // Decode from Base64
                jsonString = decodeURIComponent(escape(atob(encodedData)));
                console.log('Chat History Codec: Decoded from Base64 format');
            } catch (base64Error) {
                console.warn('Chat History Codec: Base64 decode failed, trying as plain JSON:', base64Error);
                jsonString = encodedData; // Fallback to plain JSON
            }
        } else {
            // Already plain JSON (legacy format)
            jsonString = encodedData;
            console.log('Chat History Codec: Using legacy JSON format');
        }

        const chatHistory = JSON.parse(jsonString);
        
        if (!Array.isArray(chatHistory)) {
            console.warn('Chat History Codec: Parsed data is not an array');
            return [];
        }

        console.log(`Chat History Codec: Successfully decoded ${chatHistory.length} messages`);
        return chatHistory;
    } catch (error) {
        console.error('Chat History Codec: Decoding failed:', error);
        return [];
    }
}

/**
 * Validate chat history structure
 * Ensures all messages have required properties
 * 
 * @param {Array} chatHistory - Array of message objects to validate
 * @returns {Array} Validated and cleaned chat history
 */
function validateChatHistory(chatHistory) {
    if (!Array.isArray(chatHistory)) {
        return [];
    }

    return chatHistory.filter(message => {
        // Check required properties
        if (!message || typeof message !== 'object') {
            console.warn('Chat History Codec: Invalid message object:', message);
            return false;
        }

        if (!message.name || !message.mes) {
            console.warn('Chat History Codec: Message missing required fields:', message);
            return false;
        }

        // Ensure is_user is boolean
        if (typeof message.is_user !== 'boolean') {
            message.is_user = false;
        }

        return true;
    });
}

/**
 * Format chat history for display (human readable)
 * Converts message array to formatted text
 * 
 * @param {Array} chatHistory - Array of message objects
 * @returns {string} Formatted text representation
 */
function formatChatHistoryForDisplay(chatHistory) {
    if (!Array.isArray(chatHistory) || chatHistory.length === 0) {
        return '(没有聊天记录)';
    }

    return chatHistory.map((message, index) => {
        const speaker = message.name || 'Unknown';
        const content = message.mes || '';
        const timestamp = message.timestamp ? new Date(message.timestamp).toLocaleString() : '';
        const userIndicator = message.is_user ? '👤' : '🤖';
        
        let formattedMessage = `${index + 1}. ${userIndicator} ${speaker}: ${content}`;
        if (timestamp) {
            formattedMessage += `\n   ⏰ ${timestamp}`;
        }
        
        return formattedMessage;
    }).join('\n\n---\n\n');
}

/**
 * Get chat history statistics
 * Provides useful information about the chat history
 * 
 * @param {Array} chatHistory - Array of message objects
 * @returns {Object} Statistics object
 */
function getChatHistoryStats(chatHistory) {
    if (!Array.isArray(chatHistory)) {
        return { total: 0, userMessages: 0, botMessages: 0, size: 0 };
    }

    const userMessages = chatHistory.filter(msg => msg.is_user === true).length;
    const botMessages = chatHistory.filter(msg => msg.is_user === false).length;
    const jsonSize = JSON.stringify(chatHistory).length;
    const encodedSize = encodeChatHistory(chatHistory).length;

    return {
        total: chatHistory.length,
        userMessages,
        botMessages,
        jsonSize,
        encodedSize,
        compressionRatio: jsonSize > 0 ? (encodedSize / jsonSize * 100).toFixed(1) + '%' : '0%'
    };
}

// Export functions for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    // Node.js environment
    module.exports = {
        encodeChatHistory,
        decodeChatHistory,
        validateChatHistory,
        formatChatHistoryForDisplay,
        getChatHistoryStats
    };
} else {
    // Browser environment - attach to window
    /** @type {any} */ (window).ChatHistoryCodec = {
        encodeChatHistory,
        decodeChatHistory,
        validateChatHistory,
        formatChatHistoryForDisplay,
        getChatHistoryStats
    };
}
