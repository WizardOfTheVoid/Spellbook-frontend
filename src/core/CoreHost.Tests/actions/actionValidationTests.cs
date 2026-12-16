using CoreHost.Actions;

namespace CoreHost.Tests.Actions;

public sealed class ActionValidationTests
{
    private static CoreActionRequest action(string command) => new("id", "key", "user", "normal", new(11, "0x1"),
        [new CoreCommand("console", command, "Minus", KeyboardLayoutId: "00000409")]);

    [Theory]
    [InlineData(181)]
    [InlineData(513)]
    [InlineData(8192)]
    public void consoleTextHasNoCharacterCap(int length) =>
        Assert.Null(ActionValidation.error(action($"BanById PLAYER_1 12 \"{new string('x', length)}\"")));

    [Theory]
    [InlineData("")]
    [InlineData(" ")]
    [InlineData("Serversay first\nServersay second")]
    [InlineData("Serversay bad\0text")]
    public void consoleTextStillRequiresOneNonemptyLine(string command) => Assert.NotNull(ActionValidation.error(action(command)));
}
