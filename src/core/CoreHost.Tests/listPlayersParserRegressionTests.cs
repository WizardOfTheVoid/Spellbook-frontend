using CoreHost.Services;

namespace CoreHost.Tests;

public sealed class ListPlayersParserRegressionTests
{
    private const string Header = "Name -  PlayFabPlayerId - EOSPlayerId - Score - Kills - Deaths - Ping";

    [Theory]
    [InlineData("evrim -", false)]
    [InlineData("evrim -", true)]
    [InlineData("evrim - -", false)]
    [InlineData("evrim - -", true)]
    [InlineData("Knight  -   of the - Round Table -", false)]
    [InlineData("Knight  -   of the - Round Table -", true)]
    public void preservesNamesContainingColumnSeparators(string name, bool hasDeaths)
    {
        var row = $"{name} - CAD530C545208E5 - -925093520 - -100 - 5{(hasDeaths ? " - 3" : "")} - 21 ms";
        var text = $"{Header}\n{row}";
        var parser = new ListPlayersParser();
        var result = parser.Parse(text);

        Assert.Empty(result.ParseWarnings);
        var player = Assert.Single(result.Players);
        Assert.Equal(name, player.Name);
        Assert.Equal("CAD530C545208E5", player.PlayfabId);
        Assert.Equal("-925093520", player.EosPlayerId);
        Assert.Equal(-100, player.Score);
        Assert.Equal(5, player.Kills);
        Assert.Equal(hasDeaths ? 3 : (int?)null, player.Deaths);
        Assert.Equal(21, player.PingMs);
        Assert.Equal(row, player.RawLine);
        Assert.True(parser.LooksLikeListPlayersOutput(text));
    }

    [Fact]
    public void parsesAllFiftyPlayersFromTheReportedTtRosterWithoutWarnings()
    {
        var text = File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "TestData", "listPlayersTrailingDashSample.txt"));
        var result = new ListPlayersParser().Parse(text);

        Assert.Equal(50, result.Players.Count);
        Assert.Empty(result.ParseWarnings);
        Assert.Equal(50, result.Players.Select(player => player.PlayfabId).Distinct().Count());
        Assert.Equal("5.101.165.14:10120", result.ServerAddress);
        var evrim = Assert.Single(result.Players, player => player.PlayfabId == "CAD530C545208E5");
        Assert.Equal("evrim -", evrim.Name);
        Assert.Equal("-925093520", evrim.EosPlayerId);
        Assert.Equal(572, evrim.Score);
        Assert.Equal(5, evrim.Kills);
        Assert.Null(evrim.Deaths);
        Assert.Equal(21, evrim.PingMs);
        Assert.Equal("aborfsh1", Assert.Single(result.Players, player => player.PlayfabId == "NULL").Name);
        Assert.Equal("pulmesaktuf", result.Players[^1].Name);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void malformedStatsStillProduceAnIncompleteRosterWarning(bool hasDeaths)
    {
        var invalidRow = $"evrim - - CAD530C545208E5 - -925093520 - invalid - 5{(hasDeaths ? " - 3" : "")} - 21 ms";
        var validRow = "Other player - D1AF212E333DE680 - -925093520 - 250 - 2 - 10 ms";
        var result = new ListPlayersParser().Parse($"{Header}\n{validRow}\n{invalidRow}");

        Assert.Equal("D1AF212E333DE680", Assert.Single(result.Players).PlayfabId);
        Assert.NotEmpty(result.ParseWarnings);
    }
}
